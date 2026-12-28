// Styles served inline with the authenticated Console page; no extra browser request.
const css=`
[hidden]{display:none!important}
:root{color-scheme:dark;--bg:#000;--panel:#101010;--panel2:#181818;--line:#383838;--text:#fff;--muted:#b8b8b8;--accent:#c1c1c1;--blue:#b7b7b7;--warn:#bcbcbc;--red:#acacac;--radius:7px;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-size:16px;line-height:1.45}button,select{font:inherit}button,a,select{touch-action:manipulation}a{color:var(--blue);text-decoration:none}a:hover{text-decoration:underline}button{border:1px solid var(--line);background:#292929;color:var(--text);border-radius:5px;padding:9px 12px;cursor:pointer;font-size:14px}button:hover{background:#353535;border-color:#6b6b6b}button:focus-visible,a:focus-visible,select:focus-visible{outline:2px solid var(--accent);outline-offset:3px}button:disabled{opacity:.46;cursor:not-allowed}.primary{background:#434343;color:#e0e0e0;border-color:#5f5f5f;font-weight:650}.shell{display:grid;grid-template-columns:178px minmax(0,1fr);min-height:100vh;max-width:1680px;margin:auto}.sidebar{padding:16px 10px;border-right:1px solid var(--line);position:sticky;top:0;height:100vh;background:#1c1c1c;display:flex;flex-direction:column;gap:18px}.brand{display:flex;align-items:center;gap:9px;padding:5px}.mark{width:33px;height:33px;flex:none;border-radius:6px;background:#333;color:#e2e2e2;font-weight:800;font-size:20px;text-align:center;display:grid;place-items:center;border:1px solid #4b4b4b}.brand strong{font-size:15px;letter-spacing:.1px}.small{font-size:13px;color:var(--muted)}.nav{display:flex;flex-direction:column;gap:3px}.nav button{display:flex;gap:9px;align-items:center;text-align:left;border-color:transparent;background:transparent;color:#adadad;padding:10px 9px;white-space:nowrap;font-size:14px}.nav button.active{background:#303030;color:var(--text);border-color:#454545;font-weight:650}.nav b{font-size:14px;font-weight:500;color:#8b8b8b}.nav button.active b{color:var(--accent)}.sidebar .foot{margin-top:auto;padding:7px;color:var(--muted)}main{padding:16px 20px 34px;min-width:0}.top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-bottom:13px;border-bottom:1px solid var(--line);margin-bottom:13px}.top h1{font-size:20px;font-weight:650;margin:0}.top p{font-size:13px;margin:3px 0 0;color:var(--muted)}.account{display:flex;gap:7px;align-items:center;flex-wrap:wrap}.account select,select{background:#242424;color:var(--text);border:1px solid #424242;border-radius:5px;padding:9px 10px;font-size:14px;max-width:100%}.pill{display:inline-flex;align-items:center;gap:5px;border:1px solid #454545;border-radius:4px;padding:3px 7px;font-size:12px;font-weight:600;color:#b4b4b4;white-space:nowrap;background:#2a2a2a}.pill.good{color:var(--accent);background:#313131;border-color:#494949}.pill.warn{color:var(--warn);background:#2e2e2e;border-color:#484848}.pill.bad{color:var(--red);background:#292929;border-color:#414141}.grid{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:12px}.card{border:1px solid var(--line);background:var(--panel);border-radius:var(--radius);padding:14px;min-width:0}.card h2{font-size:16px;margin:0 0 10px;font-weight:650}.span12{grid-column:span 12}.span8{grid-column:span 8}.span6{grid-column:span 6}.span4{grid-column:span 4}.metric{font-weight:700;font-size:28px;letter-spacing:-.6px;color:var(--accent);line-height:1.1;font-variant-numeric:tabular-nums}.progress{height:5px;background:#3b3b3b;border-radius:2px;overflow:hidden;margin:8px 0}.progress span{display:block;height:100%;background:var(--accent);border-radius:2px}.row{display:flex;justify-content:space-between;align-items:center;gap:9px;flex-wrap:wrap}.meta{color:var(--muted);font-size:14px}.section{font-weight:650;font-size:12px;color:var(--muted);margin-bottom:5px;letter-spacing:.3px}.list{display:flex;flex-direction:column;gap:5px}.step{display:grid;grid-template-columns:36px 1fr auto;gap:10px;align-items:center;border-bottom:1px solid var(--line);padding:8px 0}.step:last-child{border-bottom:0}.num{font-family:ui-monospace,SFMono-Regular,monospace;font-size:13px;font-weight:600;color:var(--muted);padding:5px;text-align:center}.step.done .num{color:var(--accent)}.step.claimed .num{color:var(--warn)}.title{font-weight:600;word-break:break-word}.source{font-size:13px;color:var(--muted);overflow-wrap:anywhere}.task{padding:10px 0;border-bottom:1px solid var(--line);margin:0 0 4px;background:transparent}.task:last-child{border-bottom:0}.task p{margin:4px 0}.tile{padding:12px;border:1px solid var(--line);border-radius:5px;background:#242424}.tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;margin-top:9px}.notice{border-left:2px solid var(--warn);padding:9px 10px;background:#292929;border-radius:3px;color:#cbcbcb;margin:8px 0;font-size:14px}.ok{border-left:2px solid var(--accent);padding:9px 10px;background:#2e2e2e;border-radius:3px;color:#cecece;margin:8px 0;font-size:14px}.empty{color:var(--muted);padding:14px;text-align:center;border:1px dashed #454545;border-radius:5px}.stat-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}.stat{background:#242424;padding:11px;border-radius:4px;border:1px solid var(--line)}.stat strong{font-size:23px;display:block;font-variant-numeric:tabular-nums;letter-spacing:-.3px}.stat span{color:var(--muted);font-size:13px}.files{display:grid;grid-template-columns:1fr 1fr;gap:7px}.file{background:#242424;padding:10px;border:1px solid var(--line);border-radius:5px;overflow-wrap:anywhere}.hidden{display:none!important}.toast{position:fixed;bottom:18px;left:50%;transform:translateX(-50%);background:#303030;border:1px solid #555;border-radius:6px;padding:12px 16px;z-index:20;max-width:90%;box-shadow:0 6px 30px #0009}.mono{font-family:ui-monospace,SFMono-Regular,monospace}.rule{height:1px;background:var(--line);margin:12px 0}.field{padding:8px 0}.field label{display:block;color:var(--muted);font-size:14px;margin-bottom:5px}.button-row{display:flex;gap:7px;flex-wrap:wrap}.footer{padding-top:18px;color:var(--muted);font-size:12px}.view[hidden]{display:none}
.runbar{grid-column:span 12;display:grid;grid-template-columns:minmax(0,1fr) minmax(120px,210px);gap:16px;padding:13px 15px;border:1px solid var(--line);border-radius:var(--radius);background:#222}.runbar h2{margin:0 0 5px;font-size:21px;font-weight:650;line-height:1.25}.runmeta{display:flex;gap:8px;flex-wrap:wrap;color:var(--muted);font-size:13px}.runstats{display:flex;flex-direction:column;justify-content:center}.runstats .row{align-items:baseline}.runstats strong{font-size:24px;color:var(--accent);font-variant-numeric:tabular-nums}.nextbar{grid-column:span 12;display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap;background:#262626;border:1px solid #474747;border-radius:5px;padding:9px 13px}.nextbar strong{font-size:15px;font-weight:650}.nextbar .small{color:#b3b3b3}.nextbar.alert{background:#292929;border-color:#474747}.canvas{grid-column:span 8;background:#1b1b1b;border:1px solid #424242;border-radius:var(--radius);overflow:hidden;min-width:0}.canvas-head{background:#242424;border-bottom:1px solid #3a3a3a;display:flex;justify-content:space-between;align-items:center;gap:6px;padding:9px 12px;flex-wrap:wrap}.canvas-head h2{font-size:15px;margin:0;font-weight:650}.segmented{display:inline-flex;gap:2px;background:#1a1a1a;border:1px solid #3d3d3d;border-radius:5px;padding:2px}.segmented button{padding:5px 9px;border:0;background:transparent;font-size:12px;color:#aaa}.segmented button.active{background:#383838;color:white}.graph-stage{position:relative;background-color:#141414;background-image:radial-gradient(circle,#343434 1px,transparent 1px);background-size:18px 18px;overflow:hidden;padding:22px 20px;min-height:164px}.graph-grid{position:relative;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:26px 22px;align-items:stretch;z-index:2}.wire-svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;overflow:visible}.node{position:relative;display:flex;flex-direction:column;text-align:left;border:1px solid #444;border-radius:6px;padding:0;background:#282828;min-width:0;min-height:85px;box-shadow:0 4px 10px #0005;overflow:hidden}.node:hover{background:#2d2d2d}.node.selected{border-color:#c0c0c0;box-shadow:0 0 0 1px #bbbbbb,0 4px 10px #0007}.node.claimed,.node.ready{border-color:#a0a0a0}.node.blocked{border-color:#787878}.node-head{display:flex;gap:6px;align-items:center;padding:7px 8px;background:#363636;border-bottom:1px solid #444;color:#efefef;font-size:13px;font-weight:650;line-height:1.25;min-height:33px}.node.done .node-head{background:#383838;border-color:#4b4b4b}.node.claimed .node-head,.node.ready .node-head{background:#363636;border-color:#515151}.node.blocked .node-head{background:#323232}.node-num{font-family:ui-monospace,SFMono-Regular,monospace;color:#b7b7b7;font-size:11px;flex:none}.node-name{min-width:0;overflow-wrap:anywhere}.node-body{padding:9px 9px 10px;display:flex;flex-direction:column;gap:4px;flex:1;justify-content:center}.node-agent{font-size:13px;font-weight:600;color:#d1d1d1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.node-status{display:flex;align-items:center;gap:6px;color:#aaa;font-size:12px}.dot{width:7px;height:7px;border-radius:50%;background:#797979;flex:none}.done .dot{background:var(--accent)}.claimed .dot,.ready .dot{background:var(--warn)}.blocked .dot{background:var(--red)}.node-note{font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.canvas-foot{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;border-top:1px solid #3c3c3c;background:#1d1d1d;padding:8px 12px;font-size:12px;color:var(--muted)}.legend{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.legend span{display:flex;gap:4px;align-items:center}.legend .dot.done{background:var(--accent)}.legend .dot.claimed{background:var(--warn)}.legend .dot.blocked{background:var(--red)}.inspector{grid-column:span 4;display:flex;flex-direction:column;gap:10px}.inspect-panel{border:1px solid var(--line);border-radius:var(--radius);background:#222;overflow:hidden}.inspect-head{padding:9px 12px;background:#2b2b2b;border-bottom:1px solid var(--line);font-size:14px;font-weight:650}.inspect-content{padding:12px}.inspect-content .row{margin:7px 0}.inspect-content h3{font-size:19px;margin:3px 0 6px}.inspect-content p{margin:7px 0}.details{border-top:1px solid var(--line);padding-top:9px;margin-top:9px}.details summary{font-size:14px;color:#c9c9c9;cursor:pointer;padding:4px 0}.inspect-note{overflow-wrap:anywhere}.mobile-back{display:none}.inspector .task:last-child{margin-bottom:0}.flowlist{padding:9px 14px}.flowlist button{background:none;width:100%;text-align:left;border:none;border-bottom:1px solid #333;border-radius:0;padding:8px 2px;display:grid;grid-template-columns:32px minmax(0,1fr) auto;gap:8px;align-items:center}.flowlist button.selected{background:#383838}.flowlist button:last-child{border-bottom:0}
@media(max-width:1100px){.shell{grid-template-columns:158px minmax(0,1fr)}main{padding:13px}.canvas{grid-column:span 12}.inspector{grid-column:span 12;display:grid;grid-template-columns:1fr 1fr;scroll-margin-top:100px}.mobile-back{display:inline-block;padding:4px 7px;font-size:12px}.span8,.span4{grid-column:span 12}}@media(max-width:720px){.shell{display:block}.sidebar{height:auto;position:sticky;top:0;padding:7px 10px;z-index:8;background:#1c1c1c;border-right:0;border-bottom:1px solid var(--line);gap:5px}.brand{padding:2px 2px;gap:7px}.brand strong{font-size:15px}.mark{width:28px;height:28px;font-size:17px}.sidebar .small,.sidebar .foot{display:none}.nav{flex-direction:row;overflow-x:auto;padding-bottom:2px;scrollbar-width:none;gap:4px}.nav button{white-space:nowrap;font-size:13px;padding:7px 10px;border-radius:4px}.nav b{display:none}main{padding:10px 8px 45px}.top{margin-bottom:10px;padding-bottom:9px;gap:8px}.top h1{font-size:17px}.top p{font-size:12px}.account{width:100%}.account select{flex:1;min-width:0}.account button{font-size:13px}.grid{gap:9px}.card{padding:12px;border-radius:6px}.runbar{padding:12px;grid-template-columns:minmax(0,1fr) 94px;gap:10px}.runbar h2{font-size:17px}.runmeta{font-size:12px;gap:5px}.runstats strong{font-size:22px}.runstats .meta{font-size:12px}.nextbar{padding:9px 10px}.stat-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.span6{grid-column:span 12}.files,.tiles,.inspector{grid-template-columns:1fr}.graph-stage{padding:16px 13px}.graph-grid{gap:20px 18px}.node{min-height:80px}.node-head{font-size:13px;padding:7px 7px;gap:5px}.node-body{padding:7px 8px}.node-agent{font-size:13px}.node-status{font-size:12px}.canvas-foot{font-size:12px}.legend{gap:8px}.canvas-head{padding:8px 10px}.footer{font-size:12px}}
.brand-logo{object-fit:contain;flex-shrink:0;width:34px;height:38px}.brand{gap:10px}.live-strip{display:flex;align-items:center;gap:7px;flex-wrap:wrap;font:11px ui-monospace,SFMono-Regular,Consolas,monospace;color:#a3a3a3;margin-top:7px}.live-strip>span{padding:4px 6px;background:#191919;border:1px solid #333;border-radius:4px;white-space:nowrap}.live-dot:before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:6px;background:#facc15;box-shadow:none}.live-dot.good:before{background:#22c55e}.live-dot.warm:before{background:#facc15}.live-dot.bad:before{background:#ef4444}.stale-text{color:#d1d1d1!important}.assignment-flow{display:grid;gap:12px;margin:20px 0}.assignment-flow .field{margin:0}.assignment-flow select{width:100%;min-height:42px}.nav button.active{border-color:#555}.progress{margin-block:5px}@media(max-width:720px){.brand-logo{width:27px;height:30px}.live-strip{gap:4px;font-size:10px}.live-strip>span{padding:3px 4px}.account button{min-width:fit-content}.account{flex-wrap:wrap}.assignment-flow .field select{font-size:15px}}
.cf-head{border-left:3px solid #bdbdbd}.cf-actions{display:flex;align-items:center;justify-content:flex-end;gap:7px;flex-wrap:wrap}.cf-metrics,.quota-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.cf-metrics .stat{border:1px solid #3c3c3c;padding:14px;border-radius:6px;background:#191919}.cf-metrics .stat strong{font-size:25px;color:#d6d6d6;font-variant-numeric:tabular-nums}.quota-item{padding:14px;border:1px solid #393939;border-radius:6px;background:#191919;min-width:0}.quota-item strong{font-size:14px}.quota-rate{font:12px ui-monospace,monospace;color:#bdbdbd}.quota-value{font-size:24px;font-weight:650;margin:11px 0;overflow-wrap:anywhere}.quota-value span{font-size:12px;font-weight:400;color:#9b9b9b}.quota-track{height:5px;border-radius:5px;background:#343434;overflow:hidden}.quota-track i{display:block;height:100%;border-radius:5px}.hardware-profile{display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:8px}.hardware-profile>div{padding:14px;border:1px solid #484848;border-radius:6px;background:#191919;min-width:0}.hardware-profile strong{display:block;font-size:14px;color:#eee}.hardware-profile span{display:block;color:#bdbdbd;font-size:12px;margin-top:6px}.performance-layout{display:grid;grid-template-columns:minmax(170px,220px) minmax(0,1fr);gap:16px;min-width:0}.performance-list{display:grid;align-content:start;gap:8px}.performance-item{padding:11px 12px;border:1px solid #454545;border-left:3px solid var(--metric,#8c8c8c);border-radius:5px;background:#191919;min-width:0}.performance-item small{display:block;color:#b5b5b5;line-height:1.45}.performance-item strong{display:block;margin:3px 0;font-size:19px;overflow-wrap:anywhere;color:#f4f4f4}.performance-charts{display:grid;gap:16px;min-width:0}.performance-plot{min-width:0;padding:10px 10px 7px;border:1px solid #424242;background:#171717;border-radius:5px}.performance-plot h3{font-size:15px;margin:3px 0 4px;color:#f1f1f1}.performance-plot svg{width:100%;height:auto;display:block;min-height:128px}.performance-plot .plot-grid{stroke:#404040;stroke-width:1;vector-effect:non-scaling-stroke}.performance-plot .plot-trace{fill:none;stroke-width:1.8;vector-effect:non-scaling-stroke;stroke-linejoin:round;stroke-linecap:round}.performance-plot .plot-label{fill:#bcbcbc;font:11px ui-monospace,SFMono-Regular,monospace}.performance-legend{display:flex;flex-wrap:wrap;gap:14px;font-size:12px;color:#d3d3d3}.performance-legend i{display:inline-block;width:14px;height:3px;vertical-align:middle;margin-right:5px;background:var(--series)}.performance-plot details{font-size:12px;color:#c6c6c6;margin-top:8px}.performance-plot summary{cursor:pointer;padding:6px 0}.performance-plot td,.performance-plot th{white-space:nowrap}.performance-plot .small{margin:6px 0 0}.performance-item:focus-visible,.performance-plot summary:focus-visible{outline:2px solid #d5d5d5;outline-offset:3px}@media(max-width:760px){.performance-layout{grid-template-columns:1fr}.performance-list{grid-template-columns:repeat(2,minmax(0,1fr))}.performance-item strong{font-size:17px}.performance-plot .plot-label{font-size:12px}.performance-plot{padding:8px}}@media(max-width:360px){.performance-list{grid-template-columns:1fr}}.quota-track.unknown{border:1px dashed #6a6a6a;background:transparent}.infra-table{overflow-x:auto}.infra-table table{border-collapse:collapse;min-width:690px;width:100%;font-size:13px}.infra-table th,.infra-table td{text-align:left;padding:10px 9px;border-bottom:1px solid #393939;white-space:nowrap}.infra-table th{color:#aaa;font-weight:550}.infra-table td{font-variant-numeric:tabular-nums}.cf-link{border:1px solid #434343;background:#222222;padding:7px 10px;border-radius:5px;color:#cdcdcd;font-size:13px}.source-links{display:flex;flex-wrap:wrap;gap:12px;font-size:13px}@media(max-width:880px){.cf-metrics,.quota-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.cf-actions{justify-content:flex-start}}@media(max-width:360px){.cf-metrics,.quota-grid{grid-template-columns:1fr}}
/* Release 41 owner tools */
.sidebar .nav{overflow-y:auto;min-height:0}.sidebar .foot{flex-shrink:0}.sidebar .nav button{min-height:38px}
#lock-mobile{display:none}
.draft-fields{display:grid;gap:8px;margin:12px 0}.draft-fields label{color:#bdbdbd;font-size:14px}.draft-fields textarea,.draft-fields input,.draft-fields select{width:100%;min-width:0;box-sizing:border-box;background:#181818;border:1px solid #515151;color:var(--text);border-radius:5px;padding:10px;font:inherit;font-size:16px;line-height:1.4}.draft-fields textarea:focus,.draft-fields input:focus{outline:2px solid var(--accent);outline-offset:1px}.draft-value{white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0;color:#ddd}.agent-lanes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.agent-lane{padding:12px;background:#242424;border:1px solid #444;border-radius:5px;min-width:0}.agent-lane .task p{overflow-wrap:anywhere}.review-video,.review-placeholder{width:100%;max-height:65vh;background:#111;border:1px solid #444;border-radius:8px;display:block}.review-placeholder{padding:40px 16px;color:#aaa;text-align:center}.local-file{margin:12px 0;display:grid;gap:6px;overflow-wrap:anywhere}.local-file input{max-width:100%;font-size:14px}.node.skipped{border-style:dashed;opacity:.8}.node.skipped .node-head{background:#2d2d2d}.node.skipped .dot{background:#a5a5a5}
@media(max-width:1024px){.agent-lanes{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:720px){.sidebar .nav{overflow-x:auto;overflow-y:hidden;min-height:0}.sidebar .nav button{min-height:38px}.agent-lanes{grid-template-columns:1fr}#lock-mobile{display:inline-flex}.button-row button,.draft-fields button{min-height:42px}.review-placeholder{padding:20px 10px}}


/* Console modules: neutral node panels on a compact workspace canvas. */
.console-home{min-height:100dvh;background:#151515;color:#ededed;padding:0 max(18px,env(safe-area-inset-right)) max(20px,env(safe-area-inset-bottom)) max(18px,env(safe-area-inset-left))}
.console-wrap{max-width:1100px;margin:0 auto;padding-top:16px}
.console-top{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 14px;background:#262626;border:1px solid #3b3b3b;border-radius:7px 7px 0 0}
.console-brand{display:flex;align-items:center;gap:9px;min-width:0}.console-brand img{width:32px;height:32px;flex:none;border-radius:6px}.console-brand strong{display:block;font-size:16px;font-weight:650;letter-spacing:-.015em;line-height:1.2;color:#efefef}.console-top button{min-height:40px;flex:none;background:#313131;border-color:#505050;border-radius:5px;padding:7px 13px}
.console-content{min-height:calc(100dvh - 146px);padding:24px;background-color:#191919;background-image:radial-gradient(circle,#393939 1px,transparent 1px);background-size:20px 20px;border:1px solid #3b3b3b;border-top:0;border-radius:0 0 7px 7px}
.console-module-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 16px;padding:8px 10px;background:#242424;border:1px solid #3e3e3e;border-radius:5px}.console-module-head h1{margin:0;color:#f0f0f0;font-size:18px;font-weight:650;line-height:1.2}.console-count{font:12px ui-monospace,SFMono-Regular,monospace;color:#b5b5b5;white-space:nowrap}
.console-module-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;align-items:stretch}
.console-module-card{display:flex;min-width:0;width:100%;min-height:170px;flex-direction:column;gap:0;text-align:left;padding:0;background:#282828;border:1px solid #555;border-radius:7px;color:#eeeeee;box-shadow:0 4px 12px #0004;overflow:hidden;cursor:pointer;text-decoration:none;transition:border-color .15s,background .15s}
.console-module-card:hover{border-color:#929292;background:#2d2d2d;text-decoration:none}.console-module-card:focus-visible{outline:2px solid #d0d0d0;outline-offset:3px}.console-module-card:active{background:#333}.console-module-card:disabled{opacity:.55;cursor:wait}
.console-module-card .module-title{min-width:0;display:flex;align-items:center;gap:10px;padding:11px 13px;background:#393939;border-bottom:1px solid #505050;font-size:15px;font-weight:650;line-height:1.35}.module-title strong{overflow-wrap:anywhere}.module-port{width:9px;height:9px;flex:none;border:1px solid #8b8b8b;border-radius:50%;background:#a0a0a0;box-shadow:0 0 0 2px #272727}.console-module-card.public .module-port{background:#bcbcbc}
.module-body{display:flex;align-items:center;justify-content:center;gap:12px;padding:15px 13px;flex:1;min-width:0}.module-icon{width:45px;height:45px;flex:0 0 45px;display:grid;place-items:center;border:1px solid #494949;background:#202020;border-radius:6px;color:#ededed}.module-icon img{width:29px;height:34px;object-fit:contain}.module-icon .gng-bow{width:35px;height:35px;object-fit:contain}
.module-action{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 13px;background:#222;border-top:1px solid #444;min-height:42px;color:#e6e6e6;font-size:13px;font-weight:600}.module-action span:last-child{font-size:17px;line-height:1;color:#bdbdbd}
/* The workflow module retains its full graph, tools, state and responsive
   navigation; align its containing panels with the module canvas. */
#workflow-shell{background:#191919}.console-back{width:100%;display:flex;align-items:center;gap:7px;justify-content:flex-start;border:1px solid #4a4a4a;background:#2a2a2a;white-space:nowrap;color:#dedede;min-height:40px}.console-back:hover{background:#363636}.sidebar{background:#222;gap:12px}.sidebar .brand{padding:4px 2px}.nav button{border-radius:4px}.nav button.active{background:#353535;border-color:#555}.top{border-bottom-color:#444}.card,.inspect-panel,.canvas{border-radius:6px;box-shadow:none}
@media(max-width:720px){.console-home{padding-left:max(12px,env(safe-area-inset-left));padding-right:max(12px,env(safe-area-inset-right));padding-bottom:max(12px,env(safe-area-inset-bottom))}.console-wrap{padding-top:10px}.console-top{padding:10px 11px}.console-brand{gap:8px}.console-brand img{width:30px;height:30px}.console-brand strong{font-size:15px}.console-top button{min-height:42px;font-size:13px}.console-content{min-height:calc(100dvh - 135px);padding:14px}.console-module-grid{grid-template-columns:1fr;gap:12px}.console-module-card{min-height:146px}.console-module-head{margin-bottom:12px}.module-body{padding:12px}.module-action{min-height:44px}.console-back{width:auto;min-height:38px;font-size:12px;flex-shrink:0;padding:5px 9px}.sidebar{gap:5px}}
@media(max-width:340px){.console-content{padding:10px}.console-module-card .module-title{gap:7px;padding-inline:10px}.module-body{gap:9px;padding-inline:10px}}

/* Infrastructure control panel: compact, coherent, existing views and access. */
#workflow-shell{--bg:#000;--panel:#101010;--panel2:#181818;--line:#3f3f3f;--text:#fff;--muted:#b8b8b8;--blue:#c7c7c7;--accent:#c2c2c2;--warn:#c1c1c1;--red:#b0b0b0;--radius:8px;background:var(--bg);color:var(--text);font-size:14px;line-height:1.45;max-width:none;grid-template-columns:216px minmax(0,1fr)}
#workflow-shell button,#workflow-shell select,#workflow-shell input,#workflow-shell textarea{font-family:inherit}
#workflow-shell button{border-color:#4f4f4f;background:#313131;color:var(--text);border-radius:6px;padding:8px 11px;min-height:34px;font-size:13px}
#workflow-shell button:hover{background:#444444;border-color:#787878}
#workflow-shell :is(button,a,select,input,textarea,summary):focus-visible{outline:2px solid #bfbfbf;outline-offset:3px}
#workflow-shell :is(select,input,textarea){border-color:#545454;background:#1f1f1f;color:var(--text);border-radius:6px}
#workflow-shell button:disabled{opacity:.5;cursor:not-allowed}
#workflow-shell .primary{background:#454545;border-color:#777777;color:#dddddd;font-weight:650}#workflow-shell .primary:hover{background:#666666;border-color:#9b9b9b}
#workflow-shell .sidebar{background:#1d1d1d;border-right:1px solid #373737;padding:13px 10px;gap:14px;height:100dvh;z-index:12}
#workflow-shell .brand{padding:5px 4px;gap:9px}
#workflow-shell .brand strong{font-size:14px;letter-spacing:0;color:#f2f2f2}
#workflow-shell .brand .small{color:#a1a1a1;font-size:11px}
#workflow-shell .brand-logo{width:30px;height:33px}
#workflow-shell .console-back{width:100%;background:#282828;border-color:#434343;min-height:36px}
#workflow-shell .section-menu-toggle{display:none}
#workflow-shell .nav{display:flex;flex-direction:column;gap:12px;overflow-y:auto;overscroll-behavior:contain}
#workflow-shell .nav-group{display:grid;gap:3px;min-width:0}
#workflow-shell .nav-label{margin:0;padding:3px 9px;color:#9f9f9f;font-size:10px;font-weight:700;letter-spacing:.095em;text-transform:uppercase}
#workflow-shell .nav button{display:flex;width:100%;gap:9px;align-items:center;min-height:35px;text-align:left;padding:7px 9px;border-color:transparent;color:#c4c4c4;background:transparent;white-space:normal}
#workflow-shell .nav button:hover{background:#323232;color:#f4f4f4}
#workflow-shell .nav button.active{background:#373737;border-color:#616161;color:#f2f2f2;font-weight:650;box-shadow:inset 3px 0 #b5b5b5}
#workflow-shell .nav b{display:block;flex:0 0 17px;text-align:center;color:#989898}
#workflow-shell .nav button.active b{color:#c4c4c4}
#workflow-shell .sidebar .foot{padding:9px 5px 3px;border-top:1px solid #404040;font-size:11px}
#workflow-shell .sidebar .foot p{margin:7px 0;color:#b6b6b6}
#workflow-shell main{padding:16px 18px 28px;min-width:0}
#workflow-shell .top{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:10px;border-bottom:1px solid var(--line);padding:2px 0 12px;margin:0 0 14px}
#workflow-shell .top h1{font-size:21px;line-height:1.25;margin:3px 0 2px;letter-spacing:-.025em;font-weight:650}
#workflow-shell .top p{margin:3px 0;color:var(--muted);font-size:12px}
#workflow-shell .account{display:flex;align-items:center;justify-content:flex-end;gap:7px;flex-wrap:wrap;min-width:0;max-width:100%}
#workflow-shell .account select{min-width:0;max-width:220px;font-size:13px}
#workflow-shell .account #refresh{background:#4d4d4d;border-color:#757575;color:#f5f5f5;font-weight:650}
#workflow-shell .live-strip{gap:6px;margin-top:6px;font-size:11px}
#workflow-shell .live-strip>span{padding:3px 6px;background:#222222;border-color:#434343;color:#c3c3c3}
#workflow-shell .grid{gap:10px}
#workflow-shell :is(.card,.runbar,.canvas,.inspect-panel){background:var(--panel);border-color:var(--line);box-shadow:none;border-radius:var(--radius)}
#workflow-shell .card{padding:12px}
#workflow-shell .card h2{font-size:15px;margin:0 0 9px;color:#f2f2f2;line-height:1.35;letter-spacing:-.01em}
#workflow-shell .card p{margin-block:6px;overflow-wrap:anywhere}
#workflow-shell :is(.meta,.small,.source){color:var(--muted);font-size:12px;line-height:1.45}
#workflow-shell .section{font-size:11px;color:#b8b8b8}
#workflow-shell .runbar{padding:12px 14px;gap:12px}
#workflow-shell .runbar h2{font-size:20px;letter-spacing:-.015em}
#workflow-shell .runstats strong,#workflow-shell .metric{color:#cbcbcb}
#workflow-shell .runmeta{color:var(--muted);font-size:12px}
#workflow-shell .nextbar{padding:10px 12px;background:#2c2c2c;border-color:#585858}
#workflow-shell .nextbar.alert{background:#2e2e2e;border-color:#666666}
#workflow-shell :is(.stat,.quota-item,.performance-item,.hardware-profile>div,.tile,.file){min-width:0;padding:11px;background:#202020;border-color:#484848;border-radius:6px}
#workflow-shell .stat strong,#workflow-shell .cf-metrics .stat strong,#workflow-shell .quota-value{font-size:22px;color:#eeeeee;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;letter-spacing:-.025em;line-height:1.2}
#workflow-shell .stat span{font-size:12px;color:#b6b6b6;overflow-wrap:anywhere}
#workflow-shell .quota-value{margin:9px 0}
#workflow-shell .quota-rate,#workflow-shell .quota-value span{color:#c2c2c2}
#workflow-shell .quota-track{background:#444444}
#workflow-shell .quota-track.unknown{background:transparent}
#workflow-shell .cf-head{border-left:3px solid #a3a3a3}
#workflow-shell .cf-metrics,#workflow-shell .quota-grid{gap:8px}
#workflow-shell .performance-layout{gap:12px}
#workflow-shell .performance-list{gap:7px}
#workflow-shell .performance-item strong{font-size:19px;color:#eeeeee}
#workflow-shell .performance-item small{color:#b6b6b6}
#workflow-shell .performance-charts{gap:12px}
#workflow-shell .performance-plot{background:#1c1c1c;border-color:#4f4f4f;padding:10px}
#workflow-shell .performance-plot .plot-grid{stroke:#424242}
#workflow-shell .performance-plot .plot-label{fill:#c0c0c0}
#workflow-shell .performance-plot summary{min-height:34px;padding:8px 0}
#workflow-shell .infra-table{max-width:100%;border:1px solid #424242;border-radius:6px;overflow-x:auto;overscroll-behavior-x:contain}
#workflow-shell .infra-table table{min-width:460px;width:100%;font-size:12px}
#workflow-shell .infra-table th{position:sticky;top:0;background:#313131;color:#d6d6d6;font-weight:650}
#workflow-shell .infra-table :is(th,td){padding:8px 10px;border-bottom-color:#444444}
#workflow-shell .infra-table tbody tr:nth-child(2n){background:#222222}
#workflow-shell .cf-link{background:#343434;border-color:#616161;color:#d9d9d9}
#workflow-shell .task{border-bottom-color:#434343;margin:0;padding:9px 0}
#workflow-shell .notice{background:#2d2d2d;border-left-color:#c1c1c1;color:#d5d5d5}
#workflow-shell .empty{background:#202020;border-color:#505050;color:#bbbbbb}
#workflow-shell .pill{border-color:#5f5f5f;background:#303030;color:#cecece}
#workflow-shell .pill.good{color:#d0d0d0;background:#373737;border-color:#616161}
#workflow-shell .pill.warn{color:#d0d0d0;background:#3c3c3c;border-color:#5d5d5d}
#workflow-shell .pill.bad{color:#cecece;background:#323232;border-color:#5a5a5a}
#workflow-shell .canvas-head,#workflow-shell .inspect-head{background:#303030;border-color:#505050}
#workflow-shell .graph-stage{background-color:#191919;background-image:radial-gradient(circle,#434343 1px,transparent 1px)}
#workflow-shell .canvas-foot{background:#202020;border-color:#444444;color:#bcbcbc}
#workflow-shell .node{background:#323232;border-color:#5d5d5d;box-shadow:0 3px 7px #0003;min-height:78px;padding:0}
#workflow-shell .node-head{background:#424242;border-color:#5a5a5a}
#workflow-shell .node.done{border-color:#636363}#workflow-shell .node.claimed,#workflow-shell .node.ready{border-color:#6f6f6f}#workflow-shell .node.blocked{border-color:#636363}
#workflow-shell .node.done .node-head{background:#3e3e3e;border-color:#606060}
#workflow-shell .node.claimed .node-head,#workflow-shell .node.ready .node-head{background:#3c3c3c;border-color:#636363}
#workflow-shell .node.blocked .node-head{background:#353535;border-color:#616161}
#workflow-shell .node.selected{border-color:#b1b1b1;box-shadow:0 0 0 1px #b1b1b1}
#workflow-shell .node :is(.node-status,.node-note){color:#bcbcbc}
#workflow-shell .segmented{background:#212121;border-color:#525252}
#workflow-shell .segmented button{color:#b2b2b2;background:transparent;border:0;min-height:30px;padding:5px 8px}
#workflow-shell .segmented button.active{color:#f1f1f1;background:#494949}
#workflow-shell .footer{color:#a6a6a6;font-size:11px;padding-top:12px}
#workflow-shell .section-menu-toggle{display:none}
@media(max-width:1100px){#workflow-shell{grid-template-columns:190px minmax(0,1fr)}#workflow-shell main{padding:13px}}
@media(max-width:860px){
 #workflow-shell{display:block}
 #workflow-shell .sidebar{position:sticky;top:0;height:auto;padding:7px max(10px,env(safe-area-inset-right)) 7px max(10px,env(safe-area-inset-left));border-right:0;border-bottom:1px solid #444444;gap:4px}
 #workflow-shell .brand{padding:0;min-width:0;gap:7px}
 #workflow-shell .brand-logo{width:26px;height:29px}
 #workflow-shell .brand strong{font-size:13px;line-height:1.2;overflow-wrap:anywhere}
 #workflow-shell .brand .small{display:none}
 #workflow-shell .console-back{width:auto;min-height:44px;padding:6px 9px;justify-content:center}
 #workflow-shell .section-menu-toggle{display:inline-flex;min-height:44px;align-items:center;gap:5px;justify-content:center}
 #workflow-shell .nav{display:none;flex-direction:column;gap:8px;max-height:min(52dvh,390px);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;padding:5px 2px 8px}
 #workflow-shell .sidebar[data-menu-open="true"] .nav{display:flex}
 #workflow-shell .nav button{min-height:44px;white-space:normal;padding:8px 10px;font-size:14px}
 #workflow-shell .nav-label{padding-top:5px}
 #workflow-shell .sidebar .foot{display:none}
 #workflow-shell main{padding:11px max(9px,env(safe-area-inset-right)) max(28px,env(safe-area-inset-bottom)) max(9px,env(safe-area-inset-left))}
 #workflow-shell .top{display:grid;grid-template-columns:1fr;gap:8px;padding-bottom:10px;margin-bottom:10px}
 #workflow-shell .top h1{font-size:19px}
 #workflow-shell .account{justify-content:flex-start;width:100%;gap:6px}
 #workflow-shell .account select{flex:1 1 130px;min-width:0;max-width:100%;font-size:16px}
 #workflow-shell .account #runSelect{flex:1 1 100%}
 #workflow-shell :is(button,select){min-height:44px}
 #workflow-shell :is(input,textarea){font-size:16px}
 #workflow-shell .nav button,#workflow-shell .flowlist button,#workflow-shell .segmented button{min-height:44px}
 #workflow-shell #lock-mobile{display:inline-flex;align-items:center}
 #workflow-shell .live-strip #liveClock{display:none}
 #workflow-shell .live-strip{gap:4px;font-size:10px}
 #workflow-shell .live-strip>span{padding:4px 5px}
 #workflow-shell .grid{gap:8px}
 #workflow-shell .card{padding:10px}
 #workflow-shell .span6{grid-column:span 12}
 #workflow-shell .cf-metrics,#workflow-shell .quota-grid,#workflow-shell .stat-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
 #workflow-shell :is(.stat,.quota-item,.performance-item){padding:9px}
 #workflow-shell .stat strong,#workflow-shell .cf-metrics .stat strong,#workflow-shell .quota-value{font-size:clamp(16px,4vw,21px)}
 #workflow-shell .performance-item strong{font-size:16px}
 #workflow-shell .performance-layout{grid-template-columns:1fr;gap:10px}
 #workflow-shell .performance-list{grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
 #workflow-shell .performance-plot{padding:8px}
 #workflow-shell .cf-actions{justify-content:flex-start}
 #workflow-shell .runbar{grid-template-columns:minmax(0,1fr);gap:8px;padding:11px}
 #workflow-shell .runbar h2{font-size:17px}
 #workflow-shell .runstats{display:block}
 #workflow-shell .graph-stage{padding:16px 10px}
 #workflow-shell .graph-grid{gap:18px 12px}
 #workflow-shell .node{min-height:78px;padding:0}
 #workflow-shell .infra-table table{min-width:460px}
 #workflow-shell .infra-table :is(th,td){padding:8px}
}
@media(max-width:360px){
 #workflow-shell .console-back,#workflow-shell .section-menu-toggle{font-size:12px;padding-inline:7px}
 #workflow-shell .brand-logo{width:23px;height:25px}
 #workflow-shell .brand strong{font-size:12px}
 #workflow-shell .graph-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
 #workflow-shell .performance-item small,#workflow-shell .stat span{font-size:11px}
 #workflow-shell .performance-plot svg{min-height:112px}
}
@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;transition:none!important}}

/* Pidailey Console: an OLED black workspace with Pidailey yellow actions.
   The role-gated controls, data grid, graph and responsive disclosure remain intact. */
:root{--bg:#000000;--panel:#101010;--panel2:#181818;--line:#3c3c3c;--text:#f3f3f3;--muted:#b8b8b8;--blue:#8db5fa;--accent:#ffdf43;--warn:#e4b24f;--red:#ef9aaf;--radius:7px}
body{background:var(--bg);color:var(--text)}
.console-home{background:var(--bg);color:var(--text);padding-inline:0}
.console-wrap{max-width:1100px;margin:0 auto;padding-top:0}
.console-top{position:sticky;top:0;z-index:4;border:0;border-bottom:1px solid var(--line);border-radius:0;background:var(--bg);min-height:60px;padding:12px max(24px,env(safe-area-inset-right)) 12px max(24px,env(safe-area-inset-left))}
.console-brand{gap:10px}.console-brand strong{font-size:15px;font-weight:600}
.console-content{min-height:0;padding:28px max(24px,env(safe-area-inset-right)) 28px max(24px,env(safe-area-inset-left));border:0;border-radius:0;background:transparent;background-image:none}
.console-module-head{margin-bottom:12px;padding:0;background:none;border:0;border-radius:0}
.console-module-head h1{font-size:23px;font-weight:650;letter-spacing:-.02em}
.console-count{font-family:inherit;font-size:13px;color:var(--muted)}
.console-module-grid{display:grid;grid-template-columns:1fr;gap:0;border-block:1px solid var(--line)}
.console-module-card{display:grid;grid-template-columns:44px minmax(0,1fr) auto;grid-template-areas:"icon title action";align-items:center;gap:10px;border:0;border-bottom:1px solid var(--line);border-radius:0;box-shadow:none;background:transparent;min-height:76px;padding:12px 10px}
.console-module-card:last-child{border-bottom:0}.console-module-card:hover{background:#171717}.console-module-card:active{background:#222222}
.console-module-card .module-title{grid-area:title;background:none;border:0;padding:0;font-size:15px;font-weight:600}
.module-port{display:none}.module-body{grid-area:icon;padding:0;justify-content:flex-start}
.module-icon{width:40px;height:40px;border:1px solid #474747;background:#171717;border-radius:6px;flex-basis:40px}
.module-icon img{width:21px;height:25px}.module-icon .gng-bow{width:29px;height:29px}
.module-action{grid-area:action;background:transparent;border:0;padding:0;min-height:0;color:var(--muted);font-size:12px;font-weight:500;gap:9px}.module-action span:last-child{color:var(--muted)}
#workflow-shell{--bg:#000000;--panel:#101010;--panel2:#181818;--line:#3c3c3c;--text:#f3f3f3;--muted:#b8b8b8;--blue:#8db5fa;--accent:#ffdf43;--warn:#e4b24f;--red:#ef9aaf;--radius:7px;background:var(--bg);color:var(--text);grid-template-columns:238px minmax(0,1fr)}
#workflow-shell .sidebar{background:var(--bg);border-right:1px solid var(--line);padding:14px 12px;gap:18px}
#workflow-shell .brand{padding:0 4px;min-height:40px}
#workflow-shell .brand strong{font-size:15px;font-weight:600;letter-spacing:-.01em}
#workflow-shell .brand .small{font-size:12px}
#workflow-shell .console-back{background:transparent;border-color:var(--line);font-weight:500}
#workflow-shell .nav{gap:16px}
#workflow-shell .nav-label{padding:4px 10px;color:#a9a9a9;font-size:12px;font-weight:500;letter-spacing:0;text-transform:none}
#workflow-shell .nav button{background:transparent;border-color:transparent;border-radius:6px;font-size:14px;font-weight:500;min-height:38px;padding:8px 10px;color:#dedede}
#workflow-shell .nav button:hover{background:#171717;color:var(--text)}
#workflow-shell .nav button.active{background:#1c1c1c;color:var(--text);border-color:transparent;box-shadow:inset 2px 0 var(--accent);font-weight:600}
#workflow-shell .nav button.active b{color:var(--accent)}
#workflow-shell .sidebar .foot{border-color:var(--line)}
#workflow-shell main{padding:22px clamp(16px,3vw,36px) 36px}
#workflow-shell .top{padding-bottom:15px;margin-bottom:18px}
#workflow-shell .top h1{font-size:25px;letter-spacing:-.025em;font-weight:650}
#workflow-shell .top p{font-size:13px}
#workflow-shell .live-strip{font-family:inherit;font-size:12px;gap:6px}
#workflow-shell .live-strip>span{background:#111111;border-color:var(--line);padding:4px 7px}
#workflow-shell button,#workflow-shell select,#workflow-shell input,#workflow-shell textarea{background:#161616;border-color:#464646;min-height:36px;border-radius:6px}
#workflow-shell button:hover{background:#222222;border-color:#666}
#workflow-shell .primary,#workflow-shell .account #refresh{background:#ffdf43;border-color:#ffdf43;color:#000;font-weight:600}
#workflow-shell .primary:hover,#workflow-shell .account #refresh:hover{background:#f2cc35;border-color:#ffdf43;color:#000}
#workflow-shell :is(button,a,select,input,textarea,summary):focus-visible,.console-module-card:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
#workflow-shell .grid{gap:14px}
#workflow-shell :is(.card,.runbar,.canvas,.inspect-panel){background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);box-shadow:none}
#workflow-shell .card{padding:16px}
#workflow-shell .card h2{font-size:16px;font-weight:600;margin-bottom:12px}
#workflow-shell .runbar{padding:16px}
#workflow-shell .metric,#workflow-shell .runstats strong{color:var(--text)}
#workflow-shell :is(.stat,.quota-item,.performance-item,.hardware-profile>div,.tile,.file){background:#0c0c0c;border-color:var(--line);padding:12px}
#workflow-shell .cf-head{border-left:3px solid var(--warn)}
#workflow-shell .performance-plot{background:#0c0c0c;border-color:var(--line);padding:14px}
#workflow-shell .performance-plot .plot-grid{stroke:#444;stroke-dasharray:3 4}
#workflow-shell .performance-plot .plot-label{fill:#b8b8b8;font-family:inherit}
#workflow-shell .performance-plot .plot-trace{stroke-width:2.5}
#workflow-shell .performance-legend i{height:0;width:22px;background:none;border-top:3px solid var(--series);border-radius:0}
#workflow-shell .performance-legend i[data-dash="true"]{border-top-style:dashed}
#workflow-shell .performance-plot .plot-trace[stroke="#ffffff"],#workflow-shell .performance-plot .plot-trace[stroke="#eeeeee"],#workflow-shell .performance-plot .plot-trace[stroke="#dddddd"]{stroke:var(--blue)}
#workflow-shell .performance-plot .plot-trace[stroke="#aaaaaa"]{stroke:var(--warn)}
#workflow-shell .performance-plot :is(circle[fill="#ffffff"],circle[fill="#eeeeee"],circle[fill="#dddddd"]){fill:var(--blue)}
#workflow-shell .performance-plot circle[fill="#aaaaaa"]{fill:var(--warn)}
#workflow-shell .performance-legend i:is([style*="#ffffff"],[style*="#eeeeee"],[style*="#dddddd"]){border-top-color:var(--blue)}
#workflow-shell .performance-legend i[style*="#aaaaaa"]{border-top-color:var(--warn)}
#workflow-shell .infra-table{border-color:var(--line);border-radius:7px}
#workflow-shell .infra-table th{background:#1b1b1b;color:#e0e0e0;font-weight:600}
#workflow-shell .infra-table :is(th,td){border-bottom-color:var(--line);padding:11px 12px}
#workflow-shell .infra-table tbody tr:nth-child(2n){background:#101010}
#workflow-shell .infra-table tbody tr:hover{background:#1a1a1a}
#workflow-shell .notice{background:#171717;border-left-color:var(--warn)}
#workflow-shell .ok{background:#171717;border-left-color:var(--blue)}
#workflow-shell .pill{background:#171717;color:#ddd;border-color:#686868}
#workflow-shell .pill.good{color:#a2c5ff;border-style:solid;border-color:#5d7caa;background:#252e3d}
#workflow-shell .pill.warn{color:#f0cb7a;border-style:dashed;border-color:#977744;background:#322d23}
#workflow-shell .pill.bad{color:#f2aabc;border-style:double;border-width:3px;border-color:#a66776;background:#34272c}
#workflow-shell .canvas-head,#workflow-shell .inspect-head{background:#171717;border-color:var(--line)}
#workflow-shell .graph-stage{background-color:#080808;background-image:radial-gradient(circle,#414141 1px,transparent 1px)}
#workflow-shell .canvas-foot{background:#101010;border-color:var(--line)}
#workflow-shell .node{border-color:#535353;background:#181818;box-shadow:none;padding:0}
#workflow-shell .node-head{background:#222222;border-color:#4a4a4a}
#workflow-shell .node.done{border-color:#7898c6}#workflow-shell .node.claimed,#workflow-shell .node.ready{border-color:#b69455;border-style:dashed}
#workflow-shell .node.blocked{border-color:#a66776;border-style:double;border-width:3px}
#workflow-shell .node.selected{outline:2px solid var(--accent);outline-offset:2px;box-shadow:none}
#workflow-shell .segmented{background:#0c0c0c;border-color:#444}
#workflow-shell .segmented button{background:transparent;border:0}
#workflow-shell .segmented button.active{background:#292929}
#workflow-shell .footer{color:var(--muted)}
@media(max-width:1100px){#workflow-shell{grid-template-columns:204px minmax(0,1fr)}#workflow-shell main{padding:18px}}
@media(max-width:860px){
 #workflow-shell{display:block}
 #workflow-shell .sidebar{height:auto;position:sticky;top:0;z-index:12;padding:8px max(12px,env(safe-area-inset-right)) 8px max(12px,env(safe-area-inset-left));border-right:0;border-bottom:1px solid var(--line);gap:0}
 #workflow-shell .brand{padding:0}
 #workflow-shell .section-menu-toggle,#workflow-shell .console-back{min-height:44px;background:transparent;border-color:var(--line)}
 #workflow-shell .nav{display:none;position:absolute;top:100%;left:0;width:min(82vw,344px);max-height:calc(100dvh - 68px);height:calc(100dvh - 68px);padding:16px 12px max(16px,env(safe-area-inset-bottom));overflow-y:auto;overflow-x:hidden;gap:16px;background:var(--bg);border-right:1px solid var(--line);box-shadow:12px 0 18px #0004;z-index:13}
 #workflow-shell .sidebar[data-menu-open="true"] .nav{display:flex}
 #workflow-shell .sidebar[data-menu-open="true"]~main::before{content:"";position:fixed;inset:0;background:#0008;z-index:11}
 #workflow-shell .nav button{min-height:44px}
 #workflow-shell main{padding:16px max(12px,env(safe-area-inset-right)) max(28px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left))}
 #workflow-shell .top h1{font-size:22px}
 #workflow-shell .grid{gap:12px}
 #workflow-shell .card{padding:12px}
 #workflow-shell :is(button,select){min-height:44px}
 #workflow-shell .nav-label{font-size:12px}
 #workflow-shell .performance-plot{padding:10px}
 #workflow-shell .infra-table :is(th,td){padding:9px 10px}
 .console-top{min-height:58px;padding:10px max(16px,env(safe-area-inset-right)) 10px max(16px,env(safe-area-inset-left))}
 .console-content{padding:24px max(16px,env(safe-area-inset-right)) 24px max(16px,env(safe-area-inset-left))}
 .console-module-card{min-height:70px;padding:10px 3px;gap:8px}
 .console-module-card .module-title{font-size:14px}.module-action{font-size:12px}
}
@media(max-width:360px){#workflow-shell .brand strong{font-size:12px}.module-action span:first-child{display:none}}

/* Restrained interaction motion: transitions never delay authorization or controls. */
@media(prefers-reduced-motion:no-preference){
 :root{--console-motion-fast:130ms;--console-motion-press:80ms;--console-motion-drawer:280ms;--console-motion-ease:cubic-bezier(.22,.8,.24,1)}
 #workflow-shell :is(button,select,input,textarea,summary),.console-module-card{
  transition-property:background-color,border-color,color,opacity,transform;
  transition-duration:var(--console-motion-fast);transition-timing-function:var(--console-motion-ease)
 }
 #workflow-shell button:not(:disabled):not(.node):active,.console-module-card:not(:disabled):active{
  transform:scale(.985);transition-duration:var(--console-motion-press)
 }
 #workflow-shell .nav button b{transition:color var(--console-motion-fast) var(--console-motion-ease)}
 @media(max-width:860px){
  @keyframes console-drawer-enter{from{opacity:0;transform:translateX(-100%)}to{opacity:1;transform:translateX(0)}}
  @keyframes console-backdrop-enter{from{opacity:0}to{opacity:1}}
  #workflow-shell .sidebar[data-menu-open="true"] .nav{animation:console-drawer-enter var(--console-motion-drawer) var(--console-motion-ease)}
  #workflow-shell .sidebar[data-menu-open="true"]~main::before{animation:console-backdrop-enter 200ms ease-out}
  @supports(transition-behavior:allow-discrete){
   #workflow-shell .sidebar .nav{
    transform:translateX(-100%);opacity:0;pointer-events:none;
    transition:transform var(--console-motion-drawer) var(--console-motion-ease),opacity 200ms ease,display var(--console-motion-drawer) allow-discrete
   }
   #workflow-shell .sidebar[data-menu-open="true"] .nav{transform:translateX(0);opacity:1;pointer-events:auto;animation:none}
   @starting-style{#workflow-shell .sidebar[data-menu-open="true"] .nav{transform:translateX(-100%);opacity:0}}
   #workflow-shell main::before{
    content:"";position:fixed;inset:0;background:#0008;z-index:11;opacity:0;pointer-events:none;transition:opacity 200ms ease
   }
   #workflow-shell .sidebar[data-menu-open="true"]~main::before{opacity:1;pointer-events:auto;animation:none}
  }
 }
}
@media(prefers-reduced-motion:reduce){
 #workflow-shell :is(button,select,input,textarea,summary),.console-module-card{transition:none!important;animation:none!important}
}

/* Same compact reference shell as workflow.pidailey.workers.dev. Console identity,
   authorized controls, data sources and module routing remain separate. */
.console-home,#workflow-shell{--bg:#000000;--panel:#080808;--panel2:#141414;--line:#2a2a2a;--line-hi:#525252;--text:#f0f0f0;--muted:#a8a8a8;--dim:#858585;--accent:#ffdf43;--radius:9px;background:var(--bg);color:var(--text)}
.console-home .console-wrap{max-width:none;padding:0}
.console-top,.console-workspace-topbar{display:flex;align-items:center;justify-content:space-between;gap:12px;height:57px;min-height:57px;position:sticky;top:0;z-index:25;padding:0 max(16px,env(safe-area-inset-right)) 0 max(16px,env(safe-area-inset-left));border:none;border-bottom:1px solid var(--line);border-radius:0;background:var(--bg)}
.console-top .console-brand,.console-workspace-topbar .brand{display:flex;align-items:center;gap:8px;min-width:0;padding:0;min-height:0}
.console-top .console-brand img{width:26px;height:26px;flex:none;object-fit:contain}.console-top .console-brand strong{font-size:15px;font-weight:600;letter-spacing:-.01em}
.console-home .console-content{max-width:940px;margin:0 auto;padding:34px clamp(16px,4vw,40px) 42px}
.console-home-hero{text-align:center;max-width:760px;margin:auto;padding:42px 0 26px}
.console-home-hero h1{font-size:clamp(30px,5vw,42px);font-weight:640;letter-spacing:-.03em;line-height:1.22;margin:0 0 34px}
.console-module-search{position:relative;width:100%;border:1px solid var(--line);padding:5px;border-radius:13px;display:block;background:#080808}
.console-module-search svg{width:19px;height:19px;position:absolute;left:18px;top:calc(50% - 9px);color:var(--muted);pointer-events:none}
.console-module-search input{width:100%;background:#101010;border:1px solid #373737;border-radius:10px;height:47px;padding:10px 17px 10px 44px;line-height:1.25;font-size:16px;color:var(--text)}
.console-module-search input:focus-visible,.console-nav-search input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.console-module-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:0;margin:21px 1px 12px}
.console-module-head h2{margin:0;color:var(--muted);font-size:14px;font-weight:500}
.console-count{padding:2px 8px;background:#151515;border-radius:18px;color:var(--muted);font-size:11px}
.console-module-grid{border:0;border-top:1px solid var(--line);border-radius:0}
.console-module-grid .console-module-card{border-bottom:1px solid var(--line);border-radius:0;min-height:61px;padding:11px 4px;grid-template-columns:34px minmax(0,1fr) auto}
.console-module-grid .module-icon{width:30px;height:34px;border:none;background:transparent;border-radius:0;flex-basis:30px}
.console-module-grid .module-icon img{width:20px;height:25px}.console-module-grid .module-icon .gng-bow{width:27px;height:27px}
.console-module-grid .module-title{font-size:15px;font-weight:550}
.console-module-grid .module-action{font-size:13px;color:var(--muted)}
#console-module-empty{padding:22px 0;text-align:center;color:var(--muted);font-size:14px}
#workflow-shell{grid-template-areas:"topbar topbar" "sidebar main";grid-template-columns:260px minmax(0,1fr);grid-template-rows:57px minmax(0,1fr);max-width:none;min-height:100dvh;align-items:start}
#workflow-shell .console-workspace-topbar{grid-area:topbar}
.console-workspace-topbar .workspace-top-left{display:flex;align-items:center;gap:10px;min-width:0}
#workflow-shell .console-workspace-topbar .brand-logo{width:28px;height:32px}
#workflow-shell .console-workspace-topbar .brand strong{font-size:16px;font-weight:650;letter-spacing:-.02em;color:var(--text)}
.console-top-tools{display:flex;align-items:center;justify-content:flex-end;gap:3px;position:relative;flex:none;color:var(--muted)}
.console-top-tools .console-header-icon,#workflow-shell .console-header-icon,.console-top .console-header-icon{display:inline-flex;align-items:center;justify-content:center;width:39px;height:40px;min-height:40px;padding:8px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--muted)}
.console-top-tools .console-header-icon:hover,#workflow-shell .console-header-icon:hover,.console-top .console-header-icon:hover,.console-top-tools .console-header-icon[aria-expanded=true]{background:var(--panel2);border-color:transparent;color:var(--text)}
.console-header-icon svg,.console-section-toggle svg{width:21px;height:21px}
.console-header-popover{position:absolute;z-index:35;right:0;top:calc(100% + 7px);width:min(310px,calc(100vw - 30px));border:1px solid #3b3b3b;border-radius:9px;background:#080808;box-shadow:0 9px 32px #000b;color:var(--text);padding:14px;line-height:1.5;font-size:13px}
.console-header-popover h2{font-size:15px;margin:0 0 8px;font-weight:600}.console-header-popover p{margin:8px 0;color:var(--muted)}
.console-header-popover a{color:var(--accent);display:block;margin-top:11px}
.console-header-popover .console-menu-row,#workflow-shell .console-header-popover .console-menu-row,.console-top .console-header-popover .console-menu-row{display:flex;align-items:center;justify-content:flex-start;gap:10px;width:100%;padding:10px 9px;min-height:40px;color:var(--text);background:transparent;border:0;border-radius:6px;font-size:13px;text-align:left}
.console-header-popover .console-menu-row:hover,#workflow-shell .console-header-popover .console-menu-row:hover,.console-top .console-header-popover .console-menu-row:hover{background:var(--panel2);color:var(--text)}
.console-menu-row svg{height:17px;width:17px;color:var(--muted);flex:none}
.console-account-summary{padding:7px 8px 12px;border-bottom:1px solid var(--line);margin-bottom:4px}
.console-account-summary strong{display:block;font-size:14px;font-weight:600;overflow-wrap:anywhere}.console-account-summary p{font-size:12px;margin:5px 0 0}
.console-notification-badge{position:absolute;right:4px;top:4px;min-width:12px;min-height:12px;background:var(--accent);color:#000;font-size:9px;border-radius:20px;display:grid;place-items:center}
#workflow-shell .section-menu-toggle{display:none}
#workflow-shell .sidebar{grid-area:sidebar;position:sticky;top:57px;height:calc(100dvh - 57px);min-height:0;max-height:calc(100dvh - 57px);width:100%;z-index:12;background:var(--bg);border:0;border-right:1px solid var(--line);gap:11px;padding:14px 14px;overflow-y:auto;overflow-x:hidden;scrollbar-width:thin}
#workflow-shell .sidebar-account{display:flex;align-items:center;gap:7px;min-height:57px;margin:-14px -14px 0;padding:7px 12px 8px;border-bottom:1px solid var(--line)}
.sidebar-account .sidebar-logo{width:27px;height:31px;object-fit:contain;flex:none}
.sidebar-profile-wrap{position:relative;min-width:0;flex:1;display:flex;align-items:center}
.sidebar-profile-wrap svg{position:absolute;right:5px;width:14px;height:14px;color:var(--muted);pointer-events:none}
#workflow-shell #profiles{min-width:0;width:100%;border-color:transparent;background:transparent;border-radius:6px;color:var(--text);font-size:14px;padding:7px 24px 7px 5px;min-height:39px;text-overflow:ellipsis;appearance:none;-webkit-appearance:none}
#workflow-shell #profiles:hover:not(:disabled){background:var(--panel2)}
#workflow-shell #profiles:disabled{opacity:1;color:var(--muted)}
#workflow-shell #section-close{display:none;flex:none;width:31px;min-height:36px;padding:3px;color:var(--muted);border:1px solid transparent;background:transparent;font-size:24px;font-weight:300}
.console-nav-search{position:relative;display:flex;align-items:center;margin:1px 0 4px;gap:0}
#workflow-shell .console-nav-search input{background:transparent;border:1px solid #353535;border-radius:8px;width:100%;height:36px;min-height:36px;padding:8px 48px 8px 37px;line-height:1;font-size:14px;color:var(--text)}
.console-nav-search input::-webkit-search-cancel-button{display:none}
.console-nav-search svg{position:absolute;left:12px;width:16px;height:16px;color:var(--muted);pointer-events:none}
.console-nav-search .search-shortcut{position:absolute;right:10px;font-size:10px;color:var(--dim);pointer-events:none}
#workflow-shell .console-back{border:0;border-radius:7px;background:transparent;min-height:39px;padding:9px 11px;color:var(--text);font-size:14px;gap:12px}
#workflow-shell .console-back svg{width:17px;height:17px;color:var(--muted)}
#workflow-shell .console-back:hover{background:var(--panel2)}
#workflow-shell #section-nav{display:flex;flex-direction:column;gap:3px;position:static;top:auto;left:auto;width:100%;height:auto;max-height:none;overflow:visible;padding:0;border:0;box-shadow:none;background:var(--bg);transform:none;opacity:1;pointer-events:auto;transition:none;animation:none}
#workflow-shell .nav-group{display:grid;gap:3px}
#workflow-shell .nav-label{font-size:13px;margin:19px 4px 6px;padding:0;font-weight:500;letter-spacing:0;color:var(--muted);text-transform:none}
#workflow-shell .nav-group:first-child .nav-label{margin-top:0}
#workflow-shell .nav button{background:transparent;border:0;border-radius:7px;color:var(--text);font-size:14px;font-weight:500;display:flex;align-items:center;gap:12px;min-height:39px;padding:9px 11px;box-shadow:none;line-height:1.2}
#workflow-shell .nav button.active,#workflow-shell .nav button:hover{background:#141414;color:var(--text);box-shadow:none;border:0}
#workflow-shell .nav button.active{font-weight:600}
#workflow-shell .nav button svg{width:17px;height:17px;flex:none;color:var(--muted);stroke-width:1.5}
#workflow-shell .nav-chevron{margin-left:auto;color:var(--dim);font-size:18px;line-height:1}
#console-nav-no-results{margin:6px 4px;color:var(--muted);font-size:13px}
#workflow-shell .sidebar .foot{display:block;border:none;padding:5px 0;margin-top:auto}
#workflow-shell #lock-studio{display:flex;align-items:center;gap:12px;padding:9px 11px;border-radius:7px;color:var(--text);font-size:14px}
#workflow-shell #lock-studio svg{width:17px;height:17px;color:var(--muted)}
#workflow-shell #lock-studio:hover{background:var(--panel2);text-decoration:none}
#workflow-shell #section-backdrop{display:none}
#workflow-shell>main{grid-area:main;padding:25px clamp(18px,3.1vw,40px) 44px;max-width:1440px;width:100%;margin:0 auto;min-width:0}
#workflow-shell>main::before,#workflow-shell .sidebar[data-menu-open="true"]~main::before{content:none!important;display:none!important}
#workflow-shell .top{margin-bottom:20px;padding:0 0 15px;gap:12px;align-items:center;border-color:var(--line)}
#workflow-shell .top h1{font-size:25px;font-weight:620;letter-spacing:-.025em;line-height:1.25}
#workflow-shell .top p{font-size:13px;color:var(--muted)}
#workflow-shell .account{gap:8px;justify-content:flex-end;min-width:0}
#workflow-shell .account #refresh{min-height:37px;font-size:13px;padding:8px 12px}
#workflow-shell .account #runSelect{min-height:37px;max-width:min(300px,100%);font-size:13px;background:var(--bg);border-color:var(--line-hi)}
#workflow-shell .live-strip>span{background:transparent;border-color:var(--line);font-size:11px;border-radius:6px}
#workflow-shell .grid{gap:13px}
#workflow-shell :is(.card,.runbar,.canvas,.inspect-panel,.performance-plot,.infra-table){border-color:var(--line);border-radius:9px;background:var(--panel)}
#workflow-shell .card h2{font-size:15px;font-weight:600}
#workflow-shell .card{padding:15px}
#workflow-shell :is(.stat,.quota-item,.performance-item,.tile,.file){background:var(--bg);border-color:var(--line);border-radius:9px}
#workflow-shell .performance-plot .plot-grid{stroke:#313131;stroke-dasharray:3 4}
#workflow-shell .performance-plot .plot-label{fill:#a8a8a8}
#workflow-shell .infra-table th{background:#101010;color:var(--muted)}
#workflow-shell .infra-table tbody tr:nth-child(2n){background:transparent}
#workflow-shell .infra-table tbody tr:hover{background:var(--panel2)}
@media(min-width:761px){
 #workflow-shell{display:grid;grid-template-columns:260px minmax(0,1fr)}
 #workflow-shell .sidebar{display:flex;visibility:visible;transform:none}
 #workflow-shell .sidebar[data-menu-open="true"] #section-nav{transform:none;opacity:1;pointer-events:auto;animation:none}
}
@media(max-width:760px){
 .console-top,.console-workspace-topbar{padding:0 max(12px,env(safe-area-inset-right)) 0 max(12px,env(safe-area-inset-left));gap:5px}
 .console-home .console-content{padding:18px 15px 33px}
 .console-home-hero{padding:32px 0 25px}.console-home-hero h1{font-size:clamp(29px,9vw,38px);margin:0 auto 29px}
 .console-module-search input{height:46px}
 .console-top .console-brand strong{font-size:14px}.console-top .console-brand img{width:23px;height:23px}
 .console-header-popover{position:fixed;top:57px;right:10px}
 #workflow-shell{display:block}
 #workflow-shell .console-workspace-topbar .workspace-top-left{gap:4px}
 #workflow-shell .console-workspace-topbar .brand{gap:6px}
 #workflow-shell .console-workspace-topbar .brand-logo{width:23px;height:26px}
 #workflow-shell .console-workspace-topbar .brand strong{font-size:14px}
 #workflow-shell .section-menu-toggle{display:inline-flex;align-items:center;justify-content:center;width:39px;height:40px;min-height:40px;padding:8px;border:1px solid transparent;background:transparent;color:var(--muted)}
 #workflow-shell .section-menu-toggle:hover{background:var(--panel2);border-color:transparent;color:var(--text)}
 #workflow-shell .sidebar{position:fixed;z-index:30;inset:0 auto 0 0;width:min(67vw,302px);height:100dvh;min-height:0;max-height:100dvh;border:0;border-right:1px solid var(--line);padding:14px 14px max(16px,env(safe-area-inset-bottom));transform:translateX(-105%);visibility:hidden;transition:transform .30s cubic-bezier(.22,.8,.25,1),visibility .30s}
 #workflow-shell .sidebar[data-menu-open="true"]{transform:translateX(0);visibility:visible}
 #workflow-shell .sidebar[data-menu-open="true"] #section-nav{display:flex;position:static;transform:none;opacity:1;pointer-events:auto;animation:none}
 #workflow-shell #section-close{display:inline-flex;align-items:center;justify-content:center}
 #workflow-shell #section-backdrop:not([hidden]){display:block;position:fixed;z-index:29;inset:0;background:#0009;border:0;border-radius:0;padding:0;width:100%;height:100dvh;min-height:0}
 #workflow-shell>main{padding:16px 15px 33px}
 #workflow-shell .top{grid-template-columns:1fr;gap:10px}
 #workflow-shell .top h1{font-size:24px}
 #workflow-shell .account{justify-content:flex-start}
 #workflow-shell .account #runSelect{flex:1;max-width:100%}
 #workflow-shell .card{padding:12px}
 #workflow-shell .nav button{min-height:39px}
}
@media(max-width:350px){
 .console-top-tools{gap:0}.console-top-tools .console-header-icon,#workflow-shell .console-header-icon,.console-top .console-header-icon{width:34px;min-height:38px;padding:7px}
 #workflow-shell .console-workspace-topbar .brand strong{font-size:13px}
 #workflow-shell .sidebar .nav button{gap:8px;padding:9px 7px;font-size:13px}
 .sidebar-account .sidebar-logo{width:23px;height:27px}
 #workflow-shell #profiles{font-size:12px;padding-right:19px}
 #workflow-shell #section-close{width:26px}
 .console-nav-search .search-shortcut{display:none}
 #workflow-shell .console-nav-search input{padding-right:10px}
}
@media(prefers-reduced-motion:reduce){
 #workflow-shell .sidebar,#workflow-shell #section-nav,#workflow-shell #section-backdrop,.console-header-icon,.console-header-popover{transition:none!important;animation:none!important}
}

/* Canonical assignment steps remain in dependency order. Each step has
   one identity, an explicit action and a scoped picker only when editing. */
#workflow-shell .assignment-flow{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr) minmax(0,.7fr);gap:7px;padding:3px 0 9px;border-bottom:1px solid var(--line);margin-bottom:7px}
#workflow-shell .assignment-flow .field{min-width:0;margin:0}
#workflow-shell .assignment-flow label{display:block;font-size:11px;line-height:1.3;margin:0 0 4px;color:var(--muted);font-weight:550}
#workflow-shell .assignment-flow :is(input,select){width:100%;min-width:0;background:var(--bg);border-color:var(--line-hi);border-radius:9px;font-size:14px;min-height:38px}
#workflow-shell .assignment-group[data-assignment-layer]{display:grid;gap:7px;margin-top:7px;min-width:0}
#workflow-shell .assignment-row.task{background:#000;border:1px solid #303030;border-radius:12px;padding:10px 12px;margin:0;min-width:0}
#workflow-shell .assignment-row[data-assignment-row][hidden]{display:none!important}
#workflow-shell .assignment-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:10px;min-width:0}
#workflow-shell .assignment-step{display:flex;align-items:baseline;gap:7px;flex-wrap:wrap;min-width:0}
#workflow-shell .assignment-step strong{font-size:15px;letter-spacing:-.02em;line-height:1.25;font-weight:650;overflow-wrap:anywhere}
#workflow-shell .assignment-id{font-size:10.5px;color:#aaa;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
#workflow-shell .assignment-heading .pill{margin:0;flex:none;font-size:11px}
#workflow-shell .assignment-tray{display:flex;justify-content:space-between;align-items:center;gap:10px;min-width:0}
#workflow-shell .assignment-identity{display:flex;align-items:center;gap:9px;flex:0 1 auto;min-width:0}
#workflow-shell .assignment-identity>div{min-width:0;overflow-wrap:anywhere}
#workflow-shell .assignment-identity strong{font-size:14px;font-weight:600;line-height:1.3;letter-spacing:-.015em;display:block}
#workflow-shell .assignment-identity small{font-size:11px;color:var(--muted);display:block;line-height:1.3;margin-top:2px}
#workflow-shell .assignment-logo{display:grid;place-items:center;width:30px;height:30px;flex:0 0 30px;border-radius:8px;background:#111;border:1px solid #272727;color:#ddd;font-size:13px;font-weight:650;line-height:1}
#workflow-shell .assignment-logo img{display:block;width:24px;height:24px;object-fit:contain}
#workflow-shell .assignment-logo.unassigned{background:#080808;color:#999}
#workflow-shell .assignment-actions{display:flex;justify-content:flex-end;min-width:0;flex:0 1 auto}
#workflow-shell .assignment-editor{display:grid;gap:4px;min-width:0;max-width:100%}
#workflow-shell .assignment-picker{display:flex;align-items:center;justify-content:flex-end;gap:5px;flex-wrap:wrap;min-width:0}
#workflow-shell .assignment-picker select{background:#090909;border:1px solid var(--line-hi);border-radius:9px;font-size:14px;min-height:36px;max-width:100%;width:auto;min-width:0;flex:1 1 120px}
#workflow-shell .assignment-batch{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 0 12px}#workflow-shell .assignment-batch span{margin-right:auto;color:var(--muted);font-size:13px}#workflow-shell .assignment-row button{min-height:36px;font-size:13px;border-radius:8px;line-height:1.25;white-space:nowrap;transition:background-color 140ms ease,border-color 140ms ease,color 140ms ease}
#workflow-shell .assignment-row :is(.assignment-open,.assignment-apply,[data-save-plan],[data-apply-assignment]):not(:disabled){border-color:var(--accent);color:var(--accent);background:transparent;font-weight:650}
#workflow-shell .assignment-row .assignment-open{min-width:68px}
#workflow-shell .assignment-row .assignment-close{background:#080808;color:var(--muted)}
#workflow-shell .assignment-row .assignment-review-note{font-size:11px;line-height:1.4;color:var(--muted);margin:0;text-align:right;overflow-wrap:anywhere}
/* Opening the canonical chooser reserves its complete geometry once. The
   review changes only existing control state; no flex wrapping or picker jump. */
#workflow-shell .assignment-tray:has(.manual-assignment-editor){display:grid;grid-template-columns:minmax(0,1fr);gap:7px}
#workflow-shell .assignment-tray:has(.manual-assignment-editor) .assignment-identity{min-height:42px}
#workflow-shell .assignment-tray:has(.manual-assignment-editor) .assignment-actions{display:block;min-width:0;width:100%}
#workflow-shell .manual-assignment-editor .assignment-picker{display:grid;grid-template-columns:minmax(0,1fr) 62px;gap:5px;align-items:center}
#workflow-shell .manual-assignment-editor .assignment-picker select{width:100%;min-width:0;font-size:16px}
#workflow-shell .manual-assignment-editor .assignment-picker button{width:100%;padding-inline:5px}
#workflow-shell .manual-assignment-editor .assignment-review-note{min-height:2.8em;text-align:left}

#workflow-shell .assignment-row details>summary{cursor:pointer;padding:4px 0;color:var(--muted);font-size:12px}
#workflow-shell .assignment-row details[open]>summary{color:var(--text)}
@media(max-width:760px){
 #workflow-shell .assignment-flow{grid-template-columns:minmax(0,1fr) minmax(88px,.7fr);gap:6px 8px;padding:2px 0 8px}
 #workflow-shell .assignment-flow>.field:first-child{grid-column:1/-1}
 #workflow-shell .assignment-flow :is(input,select){font-size:16px;min-height:38px;padding:6px 8px}
}
@media(max-width:480px){
 #workflow-shell .assignment-heading{margin-bottom:7px;gap:6px}
 #workflow-shell .assignment-step{gap:4px}
 #workflow-shell .assignment-id{font-size:10px}
 #workflow-shell .assignment-row.task{padding:10px}
 #workflow-shell .assignment-tray:has(.assignment-editor){flex-wrap:wrap}
 #workflow-shell .assignment-tray:has(.assignment-editor) .assignment-actions{flex:1 1 100%}
 #workflow-shell .assignment-row .assignment-review-note{text-align:left}
}
@media(prefers-reduced-motion:reduce){#workflow-shell .assignment-row button{transition:none!important}}

/* A mobile drawer has one scrollable section. The account/search/module
   controls and Lock Studio footer never overlap or shrink into the list.
   The document lock is applied by setSectionScrollLock, not to the drawer. */
@media(max-width:760px){
 #workflow-shell .sidebar{height:100vh;height:100dvh;max-height:100dvh;min-height:0;overflow:hidden;overscroll-behavior:none;display:flex;flex-direction:column;gap:9px;padding-top:max(14px,env(safe-area-inset-top));padding-bottom:max(12px,env(safe-area-inset-bottom))}
 #workflow-shell .sidebar>.sidebar-account,#workflow-shell .sidebar>.console-nav-search,#workflow-shell .sidebar>.console-back,#workflow-shell .sidebar>#console-nav-no-results,#workflow-shell .sidebar>.foot{flex:0 0 auto}
 #workflow-shell .sidebar .sidebar-account{margin-top:calc(-1 * max(14px,env(safe-area-inset-top)));padding-top:max(7px,env(safe-area-inset-top));min-height:57px}
 #workflow-shell .sidebar #section-nav,#workflow-shell .sidebar[data-menu-open="true"] #section-nav{position:static;display:flex;flex:1 1 0%;min-height:0;max-height:none;height:auto;width:100%;overflow-x:hidden;overflow-y:auto;overscroll-behavior-y:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y;scrollbar-width:thin;padding-bottom:6px}
 #workflow-shell .sidebar #section-nav>.nav-group{flex:0 0 auto;min-width:0}
 #workflow-shell .sidebar #section-nav button{touch-action:pan-y;flex-shrink:0}
 #workflow-shell .sidebar>.foot{margin-top:0;padding:7px 0 0;background:var(--bg);border-top:1px solid var(--line);position:relative;inset:auto;transform:none}
 #workflow-shell .sidebar #lock-studio{min-height:44px;padding:10px 11px;white-space:nowrap}
 #workflow-shell #section-backdrop:not([hidden]){touch-action:none;overscroll-behavior:none;height:100vh;height:100dvh}
}
/* Monitoring: flat OLED surfaces, hierarchy, observed status and data only. */
#workflow-shell .monitor-overview{grid-column:1/-1;background:#000;border:1px solid #393939;border-left:1px solid #393939;border-radius:10px;grid-template-columns:minmax(0,1fr) auto;gap:12px;padding:19px;align-items:start}
#workflow-shell .monitor-overview .section{font-size:11px;letter-spacing:.055em;color:#a9a9a9;font-weight:600}
#workflow-shell .monitor-overview h2{font-size:23px;line-height:1.3;font-weight:600;letter-spacing:-.025em;margin:4px 0 6px}
#workflow-shell .monitor-overview .small[role=status]{grid-column:1/-1;margin:0;color:#aaa}
#workflow-shell .monitor-card{background:#000;border:1px solid #383838;border-radius:10px;padding:18px;overflow:hidden}
#workflow-shell .monitor-card h2{font-size:17px;letter-spacing:-.015em;line-height:1.35;font-weight:600;margin-bottom:15px}
#workflow-shell .monitor-card h3{font-size:14px;letter-spacing:-.01em;font-weight:600;color:#e9e9e9;margin:16px 0 10px}
#workflow-shell .monitor-card .stat-grid,#workflow-shell .monitor-card .cf-metrics,#workflow-shell .monitor-card .quota-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,155px),1fr));gap:9px;margin:8px 0 12px}
#workflow-shell .monitor-card :is(.stat,.quota-item,.performance-item){background:#000;border:1px solid #343434;border-radius:8px;padding:14px;min-width:0;box-shadow:none}
#workflow-shell .monitor-card .stat strong{font-size:clamp(18px,2.5vw,26px);font-weight:600;line-height:1.2;font-variant-numeric:tabular-nums;letter-spacing:-.025em;color:#f3f3f3;overflow-wrap:anywhere}
#workflow-shell .monitor-card .stat span{display:block;font-size:12px;color:#a8a8a8;margin-top:6px;line-height:1.4}
#workflow-shell .monitor-card .quota-value{font-size:23px;font-weight:600;letter-spacing:-.025em;color:#f3f3f3}
#workflow-shell .monitor-card .quota-track{background:#282828;height:6px;border-radius:20px}
#workflow-shell .monitor-card .quota-track.unknown{background:transparent;border:1px dashed #626262}
#workflow-shell .monitor-card :is(button,.cf-link),#workflow-shell .monitor-overview button{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:38px;padding:9px 12px;border-radius:7px;background:#000;border:1px solid #4b4b4b;color:#eee;font-size:13px;font-weight:550;line-height:1.4;text-decoration:none;white-space:normal}
#workflow-shell .monitor-card :is(button,.cf-link):hover,#workflow-shell .monitor-overview button:hover{border-color:#aaa;background:#121212}
#workflow-shell .monitor-card button.primary,#workflow-shell .monitor-overview button.primary{background:#ffdf43;color:#080808;border-color:#ffdf43}
#workflow-shell .monitor-card button.primary:hover,#workflow-shell .monitor-overview button.primary:hover{background:#ffe66b;box-shadow:none}
#workflow-shell .monitor-card :is(button,.cf-link,input,select):focus-visible,#workflow-shell .monitor-overview button:focus-visible{outline:2px solid #ffdf43;outline-offset:3px}
#workflow-shell .monitor-card .field label,#workflow-shell .monitor-filter label{font-size:13px;font-weight:500;color:#ccc}
#workflow-shell .monitor-filter{display:flex;align-items:center;gap:10px;margin-bottom:12px;flex-wrap:wrap}
#workflow-shell .monitor-filter input,#workflow-shell .monitor-card select{background:#000;border:1px solid #4b4b4b;border-radius:7px;color:#eee;padding:9px 11px;min-height:38px;font-size:13px;min-width:0;max-width:100%}
#workflow-shell .monitor-filter input{flex:1 1 200px}
#workflow-shell .monitor-card .performance-layout{grid-template-columns:minmax(180px,230px) minmax(0,1fr);gap:13px}
#workflow-shell .monitor-card .performance-item{border-left:3px solid #666}
#workflow-shell .monitor-card .performance-plot{background:#000;border:1px solid #343434;border-radius:8px;padding:12px;min-width:0}
#workflow-shell .monitor-card .performance-plot h3{margin:0 0 5px;color:#eee}
#workflow-shell .monitor-card .performance-plot .plot-grid{stroke:#383838;stroke-dasharray:4 5}
#workflow-shell .monitor-card .performance-plot .plot-trace{stroke-width:2}
#workflow-shell .monitor-card .performance-plot .plot-label{font-size:11px;fill:#a6a6a6}
#workflow-shell .monitor-card .performance-legend{padding:6px 2px;gap:12px}
#workflow-shell .monitor-card .performance-plot details{border-top:1px solid #333;padding-top:7px}
#workflow-shell .monitor-card .infra-table{background:#000;border:1px solid #343434;border-radius:8px;overflow-x:auto;max-width:100%}
#workflow-shell .monitor-card .infra-table th{background:#111;color:#bcbcbc;font-weight:550}
#workflow-shell .monitor-card .infra-table th,#workflow-shell .monitor-card .infra-table td{padding:11px 12px;border-bottom:1px solid #333}
#workflow-shell .monitor-video-table table{min-width:550px}
#workflow-shell .monitor-video-table td:first-child{white-space:normal;min-width:185px;max-width:380px;overflow-wrap:anywhere}
#workflow-shell .monitor-video-table [hidden],#workflow-shell #videoMetricsEmpty[hidden]{display:none!important}
#workflow-shell .monitor-card .task{background:transparent;padding:13px 0;border-bottom:1px solid #303030}
#workflow-shell .monitor-card .task:last-child{border-bottom:0}
#workflow-shell .monitor-card .task strong{font-weight:600;overflow-wrap:anywhere;min-width:0}
#workflow-shell .monitor-card .empty{border:1px dashed #424242;border-radius:8px;color:#aaa;background:#000;padding:18px 12px}
#workflow-shell .monitor-card .notice{background:#090909;border-left:2px solid #a58843;color:#ccc;border-radius:5px}
#workflow-shell .monitor-card .hardware-profile>div{background:#000;border:1px solid #343434;border-radius:8px;color:#eee}
#workflow-shell .monitor-card .hardware-profile>div span{color:#aaa;overflow-wrap:anywhere}
#workflow-shell .monitor-card .source-links{gap:9px;flex-wrap:wrap}
#workflow-shell .monitor-badge{display:inline-flex;align-items:center;gap:7px;max-width:100%;width:max-content;padding:4px 8px;border:1px solid #555;border-radius:20px;font-size:12px;font-weight:500;line-height:1.3;color:#c8c8c8;white-space:normal;background:#080808}
#workflow-shell .monitor-badge i{width:7px;height:7px;flex:none;border-radius:50%;background:currentColor}
#workflow-shell .monitor-badge.monitor-up{color:#64cf93;border-color:#35694a}
#workflow-shell .monitor-badge.monitor-down{color:#f08a8a;border-color:#834949}
#workflow-shell .monitor-badge.monitor-warn{color:#e8c66a;border-color:#786338}
#workflow-shell .monitor-outcomes{border:1px solid #343434;border-radius:8px;overflow:hidden}
#workflow-shell .monitor-outcome{display:grid;grid-template-columns:5px minmax(0,1fr) auto;align-items:center;gap:10px;padding:11px 13px;border-bottom:1px solid #333}
#workflow-shell .monitor-outcome:last-child{border-bottom:0}
#workflow-shell .monitor-outcome-bar{width:4px;height:34px;background:#777;border-radius:4px}
#workflow-shell .monitor-outcome-bar.monitor-up{background:#64cf93}#workflow-shell .monitor-outcome-bar.monitor-down{background:#e96060}
#workflow-shell .monitor-outcome strong{overflow-wrap:anywhere}
#workflow-shell .monitor-outcome p{margin:4px 0 0}
@media(max-width:940px){#workflow-shell .monitor-card .performance-layout{grid-template-columns:1fr}#workflow-shell .monitor-card .performance-list{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:760px){#workflow-shell .monitor-overview{grid-template-columns:1fr;padding:14px}#workflow-shell .monitor-overview .cf-actions{justify-content:flex-start}#workflow-shell .monitor-overview h2{font-size:21px}#workflow-shell .monitor-card{padding:13px}#workflow-shell .monitor-card h2{font-size:16px}#workflow-shell .monitor-card .performance-plot{padding:8px}#workflow-shell .monitor-card .performance-plot svg{min-height:100px}#workflow-shell .monitor-card .performance-list{grid-template-columns:repeat(2,minmax(0,1fr))}#workflow-shell .monitor-card :is(.stat,.quota-item){padding:11px}}
@media(max-width:360px){#workflow-shell .monitor-card .performance-list,#workflow-shell .monitor-card :is(.stat-grid,.cf-metrics,.quota-grid){grid-template-columns:minmax(0,1fr)}#workflow-shell .monitor-card{padding:10px}}

/* Consistent, quiet OLED card surfaces; keep existing grids and navigation intact. */
#workflow-shell :is(.card,.monitor-card,.inspect-panel,.canvas){border-color:#303030;border-radius:12px;background:#000;box-shadow:none}
#workflow-shell :is(.stat,.quota-item,.performance-item,.tile,.file,.assignment-row.task,.monitor-card .performance-plot,.monitor-card .infra-table){border-color:#303030;border-radius:10px;background:#000;box-shadow:none}
#workflow-shell .card h2{letter-spacing:-.025em;font-weight:650}
#workflow-shell .account-tools{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 0}
#workflow-shell .account-count{font-size:13px;font-weight:600;color:var(--muted);font-variant-numeric:tabular-nums}
#workflow-shell .account-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
#workflow-shell .account-list{margin-top:8px;border-top:1px solid #303030}
#workflow-shell .account-row{padding:15px 0;border-bottom:1px solid #303030;min-width:0;overflow-wrap:anywhere}
#workflow-shell .account-row:last-child{border-bottom:0;padding-bottom:4px}
#workflow-shell .account-row .rule{display:none}
#workflow-shell .account-row .small,#workflow-shell .account-row .source{margin:5px 0}
#workflow-shell .account-row :is(select,button),#workflow-shell .account-tools button{min-height:38px;border-radius:8px;max-width:100%}
#workflow-shell .account-row select{min-width:min(150px,100%)}
#workflow-shell .account-row [data-portal-action="approve"],#workflow-shell .account-row [data-portal-action="access"]{background:#ffdf43;color:#080808;border-color:#ffdf43;font-weight:600}
#workflow-shell .account-row [data-portal-action="approve"]:disabled,#workflow-shell .account-row [data-portal-action="access"]:disabled{opacity:.55}
#workflow-shell .account-row [data-portal-action="approve"]:not(:disabled):hover,#workflow-shell .account-row [data-portal-action="access"]:not(:disabled):hover{background:#ffe66b}

#workflow-shell .account-link{background:transparent;border-color:transparent;color:var(--accent);padding-inline:9px}
#workflow-shell .account-link:not(:disabled):hover{background:#121212;border-color:#303030}
#workflow-shell .account-list .empty{background:transparent;border:0;padding:20px 0;color:var(--muted)}
@media(max-width:480px){#workflow-shell .account-tools{align-items:flex-start}#workflow-shell .account-row .account-actions select{flex:1 1 100%}#workflow-shell .account-row{padding:12px 0}}

/* Quiet existing card surfaces, readable system typography and compact rhythm. */
#workflow-shell :is(.card,.monitor-card){padding:13px;border-radius:12px}
#workflow-shell :is(.runbar,.nextbar,.inspect-panel,.canvas){border-radius:12px}
#workflow-shell :is(.card,.monitor-card) h2{font-weight:650;letter-spacing:-.025em;line-height:1.3}
#workflow-shell :is(.card,.monitor-card) .task:not(.assignment-row){padding-block:9px}
#workflow-shell :is(.card,.monitor-card) :is(.meta,.small){line-height:1.4}
@media(max-width:360px){#workflow-shell :is(.card,.monitor-card){padding:10px}}


#workflow-shell .pill.good{color:#64cf93;border-color:#35694a;background:#14281d}#workflow-shell .pill.warn{color:#e8c66a;border-color:#786338;background:#302818}#workflow-shell .pill.bad{color:#f08a8a;border-color:#834949;background:#301a1a}#workflow-shell .node.ready .dot,#workflow-shell .dot.ready{background:#64cf93}#workflow-shell .node.ready{border-color:#35694a;border-style:solid}#workflow-shell .node.ready .node-status{color:#64cf93}#workflow-shell .node.paused .node-status{color:#e8c66a}#workflow-shell .node.paused .dot{background:#e8c66a}#workflow-shell .node.blocked .node-status{color:#f08a8a}#workflow-shell .node.blocked .dot,#workflow-shell .dot.blocked{background:#f08a8a}

#workflow-shell .sidebar #section-nav{flex:1 1 0%;min-height:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior-y:contain;scrollbar-width:thin;padding-bottom:6px}
#workflow-shell .sidebar #section-nav>.pipeline-folder,#workflow-shell .sidebar #section-nav>.nav-group{flex:0 0 auto;min-width:0}
#workflow-shell .sidebar>.foot{flex:0 0 auto;margin-top:0}
#workflow-shell .pipeline-folder{border-bottom:1px solid var(--line);padding:3px 0}
#workflow-shell .pipeline-folder summary{cursor:pointer;color:#ececec;padding:7px 9px;font-size:14px;font-weight:600;min-height:36px;overflow-wrap:anywhere}
#workflow-shell .pipeline-folder:not([open])>button{display:none}
#workflow-shell .pipeline-folder[open]>button{padding-left:24px}
#workflow-shell .pipeline-folder>button>svg{flex:0 0 17px;width:17px;height:17px}
#workflow-shell .pipeline-folder>button>span:not(.nav-chevron){min-width:0;overflow-wrap:anywhere}
#workflow-shell .pipeline-folder>button>.nav-chevron{flex:none}
#workflow-shell .pipeline-folder summary:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.universal-view{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:10px;width:100%}
.universal-form{display:grid;gap:12px}.universal-form label,.universal-label{display:grid;gap:5px;width:100%;min-width:0}
.universal-form input,.universal-form textarea,.universal-stage textarea{width:100%;font:inherit;color:var(--text);background:#121212;border:1px solid var(--line);border-radius:8px;padding:10px;resize:vertical}
.universal-stage{display:flex;align-items:center;justify-content:space-between;gap:12px;border-top:1px solid var(--line);padding:10px 0;min-width:0}
.universal-agent-mark{display:inline-flex;align-items:center;gap:5px;vertical-align:middle}.universal-agent-mark img{object-fit:contain;flex:none;width:24px;height:24px}
.universal-stage>div{min-width:0;overflow-wrap:anywhere}.universal-stage select{max-width:50%;min-width:100px}.universal-stage.control{flex-wrap:wrap;align-items:flex-start}.universal-stage.control label{display:grid;gap:6px;width:100%}
@media(max-width:760px){.universal-stage{align-items:flex-start}.universal-stage select{max-width:50%}}
#workflow-shell .top .framework-heading{font-size:12px;color:var(--muted);font-weight:600;margin:0 0 4px;letter-spacing:.02em}
.universal-report-body{white-space:pre-wrap;overflow-wrap:anywhere;max-height:60vh;overflow:auto;margin:10px 0;padding:12px;border:1px solid var(--line);border-radius:6px;color:var(--text);background:var(--bg)}
`;

export {css};
