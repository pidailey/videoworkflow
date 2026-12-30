// Actual Chromium geometry/UI fixture for the 15 generic Console workflows.
// All catalog, run and revision responses are in-memory; no provider actions.
// Run with PIPELINE_CHROMIUM=/path/to/chromium node scripts/test-pipeline-ui-browser.mjs.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createPipelineDesk,pipelineDeskCss} from '../worker/pipeline-ui.js';
import {renderActivityRow} from '../worker/activity-layout.js';
import {createCreatorBadges} from '../worker/creator-badge.js';
import {agentIcon} from '../worker/agent-icons.js';
import {googleSansAsset} from '../worker/google-sans.js';
import {page as studioPage} from '../worker/studio-page.js';
import {client} from '../worker/studio-client.js';
import {pipelineCatalog} from '../worker/pipeline-catalog.js';
import {css} from '../worker/studio-style.js';
assert.equal(pipelineCatalog.pipelines.length,15);
assert(css.includes(pipelineDeskCss),'the deployed Console CSS must include the actual generic desk styles');
const executablePath=process.env.PIPELINE_CHROMIUM;
if(!executablePath){console.log('PASS deployed generic desk CSS and canonical catalog; set PIPELINE_CHROMIUM for the actual browser geometry test');process.exit(0)}
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const start=client.indexOf('function consoleActivity('),end=client.indexOf('const previewCatalog = ',start);
const creatorStart=client.indexOf('function consoleCreatorMake('),creatorEnd=client.indexOf('// The shared Portal renderer',creatorStart);
assert(start>=0&&end>start&&creatorStart>=0&&creatorEnd>creatorStart);
const adapters=client.slice(creatorStart,creatorEnd)+client.slice(start,end);
try{
 for(const width of [1280,390,320]){
  const p=await browser.newPage({viewport:{width,height:840}});const browserErrors=[];p.on('pageerror',e=>browserErrors.push(String(e)));
  // Fulfil the actual shell/agent assets locally rather than browsing a live app.
  await p.route('**/*',async route=>{const path=new URL(route.request().url()).pathname;if(path==='/')return route.fulfill({contentType:'text/html',body:studioPage.replace(/<script[^>]*src="\/app\.js[^>]*><\/script>/g,'')});const font=googleSansAsset(new Request(route.request().url()));if(font)return route.fulfill({contentType:'font/woff2',body:Buffer.from(await font.arrayBuffer())});const icon=agentIcon('GET',path);if(icon)return route.fulfill({contentType:'image/png',body:Buffer.from(await icon.arrayBuffer())});return route.fulfill({status:204,body:''})});
  await p.goto('https://fixture.invalid/');
  await p.evaluate(async()=>{await document.fonts.load('400 16px "Google Sans"','Workflow');await document.fonts.ready});
  assert(await p.evaluate(()=>[...document.fonts].some(f=>f.family==='Google Sans'&&f.status==='loaded')&&getComputedStyle(document.body).fontFamily.includes('Google Sans')));
  await p.evaluate(({source,activity,badges,adapters,catalog})=>{
   document.getElementById('console-home').hidden=true;document.getElementById('workflow-shell').hidden=false;
   const renderActivityRow=eval('('+activity+')'),createCreatorBadges=eval('('+badges+')'),creatorBadges=createCreatorBadges();
   const {consoleActivity,consoleCreatorBadge}=eval('(()=>{'+adapters+';return {consoleActivity,consoleCreatorBadge}})()');
   const createPipelineDesk=eval('('+source+')'),esc=x=>String(x??'').replace(/[&<>\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
   let currentTab='',full=true,identity=1;const writes=[],traffic=[],head='a'.repeat(40),allRows=[],states=new Map();
   const label='Detailed objective including long references '+ 'unbroken'.repeat(15);
   for(const def of catalog.pipelines){
    const run='fixture-run-'+def.id,other='another-run-'+def.id;
    const custom={...def,stages:def.stages.map((s,i)=>i===0?{...s,label:s.label+' · '+('extended-stage-'.repeat(5)),deliverable:s.deliverable+' '+('evidence-reference-'.repeat(7))}:s)};
    const steps=Object.fromEntries(custom.stages.map((s,i)=>[s.id,{state:i===0?'done':i===1?'claimed':i===2?'blocked':'pending',agent:['ChatGPT','Muse','Claude','Gemini'][i%4],...(i===0?{report_sha256:'b'.repeat(64)}:{})}]));
    const record={pipeline:def.id,run,objective:label,revision:9,definition:custom,steps,approvals:{},events:[{action:'claim',revision:8,agent:'Muse',step:custom.stages[1]?.id||custom.stages[0].id,note:'reference-'+('x'.repeat(180))}]};
    states.set(def.id+'/'+run,record);states.set(def.id+'/'+other,{...record,run:other,objective:'Other verified run '+def.label});
    allRows.push({pipeline:def.id,run,objective:label,creator:null},{pipeline:def.id,run:other,objective:'Other verified run '+def.label,creator:null});
   }
   function projection(s,view){const stages=s.definition.stages,first=stages[0],second=stages[1]||first;return {
    handoffs:{edges:stages.slice(1).map((r,i)=>({from:stages[i].id,to:r.id,ready:i===0})),ready:[second.id],events:s.events},
    recovery:{blocked:[{step:second.id,reason:'Waiting for exact verified source '+('reason-'.repeat(24)),dependencies:[first.id]}],releasable:[{step:second.id,agent:'Muse'}]},
    quality:{gates:stages.map((r,i)=>({step:r.id,required:true,approved:i===0,agent:'Gemini'})),criteria:stages.map(r=>({step:r.id,deliverable:r.deliverable,role:r.role})),reports:[{step:first.id,sha256:'b'.repeat(64),verified:true}]},
    review:{gates:stages.map(r=>({step:r.id,required:true,approved:false,agent:'Claude'})),events:s.events},
    analytics:{total:stages.length,pending:Math.max(0,stages.length-3),claimed:1,done:1,assigned:stages.length,approved:0,revision:s.revision,events:{claim:1,complete:1,release:0,approve:0}}
   }[view]}
   window.fetch=async(path,opts={})=>{traffic.push(path);if(opts.method==='POST'){writes.push(path);throw Error('unexpected fixture write')};const ok=j=>({ok:true,status:200,json:async()=>structuredClone(j)});if(path==='/api/pipelines')return ok({source_head:head,catalog,runs:allRows});const [, , ,domain,run,view,step]=path.split('/'),state=states.get(domain+'/'+run);if(!state)throw Error('unknown fixture path '+path);if(view==='reports')return ok({pipeline:domain,run,step,revision:state.revision,sha256:'b'.repeat(64),report:'Verified public-safe report\n'+('UNBROKEN-EVIDENCE-'.repeat(90))});if(view)return ok({pipeline:domain,run,revision:state.revision,view,data:projection(state,view)});return ok({source_head:head,state,creator:null})};
   const body=document.getElementById('body'),host=document.createElement('div');host.className='universal-view span12 grid';host.dataset.universalView='';body.replaceChildren(host);
   const card=(title,html,span='span6')=>'<section class="card '+span+'"><h2>'+esc(title)+'</h2>'+html+'</section>';
   let desk;const paint=()=>{host.innerHTML=desk.render()};desk=createPipelineDesk({esc,card,toast(){},readable:()=>true,writable:()=>full,scope:()=>identity,eligible:()=>true,tab:()=>currentTab,paint,activityRow:consoleActivity,creatorBadge:(record,domain,run,slot)=>consoleCreatorBadge(record,domain,run,true,slot),lifecycleControls:(domain,def,run)=>card('Run management','<div class="run-lifecycle-controls"><button type="button" class="primary" data-universal-action="lifecycle-create">Create run</button>'+(run?'<button type="button" data-universal-action="lifecycle-delete">Delete run</button>':'')+'</div>','span12')});
   host.addEventListener('click',e=>{const b=e.target.closest('button[data-universal-action]');if(b&&!b.disabled)void desk.click(b)});
   host.addEventListener('change',e=>{if(e.target.matches('select[data-universal-agent]'))void desk.change(e)});
   const settle=async()=>{for(let i=0;i<5;i++)await Promise.resolve();await new Promise(r=>requestAnimationFrame(r));await new Promise(r=>requestAnimationFrame(r));};
   const enter=async(domain,view)=>{currentTab='pipeline:'+domain+':'+view;desk.enter(currentTab);paint();await settle()};
   window.fixture={desk,host,enter,settle,traffic,writes,restrict:()=>{full=false;identity++;desk.clear();paint()},check(){
    const errors=[];const visible=el=>el.getClientRects().length&&getComputedStyle(el).display!=='none'&&getComputedStyle(el).visibility!=='hidden',contains=(outer,inner)=>inner.left>=outer.left-2&&inner.right<=outer.right+2;
    const frame=host.getBoundingClientRect();if(frame.width<=0||frame.left< -1||frame.right>innerWidth+2)errors.push('host exceeds viewport '+frame.width+'/'+innerWidth);
    const checkWidth=el=>{if(visible(el)&&el.clientWidth>0&&el.scrollWidth>el.clientWidth+3)errors.push('horizontal overflow '+el.className+' '+el.scrollWidth+'/'+el.clientWidth)};
    for(const el of [host,...host.querySelectorAll('.card,.runbar,.nextbar,.pipeline-run-picker,.creator-run-list,.creator-run-button,.pipeline-fact-row,.pipeline-stat-grid,.stat,.assignment-layout-row,.assignment-layout-agent,.assignment-layout-task,.assignment-layout-controls,.activity-layout-actions,.pipeline-evidence-field,.pipeline-evidence-check,.universal-report-body')])checkWidth(el);
    for(const el of host.querySelectorAll('.card,.runbar,.nextbar,.pipeline-context-head,.pipeline-fact-row,.assignment-layout-row,.activity-layout-actions,.pipeline-action-row,.pipeline-run-picker,.creator-run-list,.pipeline-evidence-check')){
     if(!visible(el))continue;const r=el.getBoundingClientRect();const children=[...el.children].filter(visible);for(const child of children){const c=child.getBoundingClientRect();if(!contains(r,c))errors.push('child outside '+el.className+' → '+child.className)}
     if(!el.matches('.pipeline-context-head,.pipeline-fact-row,.assignment-layout-row,.pipeline-evidence-check,.runbar,.nextbar,.pipeline-action-row'))continue;
     for(let i=0;i<children.length;i++)for(let j=i+1;j<children.length;j++){const a=children[i].getBoundingClientRect(),b=children[j].getBoundingClientRect();if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2)errors.push('overlap '+el.className+' '+children[i].className+' / '+children[j].className)}
    }
    for(const el of host.querySelectorAll('button:not(:disabled),select:not(:disabled),summary'))if(widthOfViewport()<450&&visible(el)&&el.getBoundingClientRect().height<39)errors.push('small mobile control '+el.textContent.slice(0,40));
    function widthOfViewport(){return innerWidth}
    return [...new Set(errors)]
   }};
  },{source:createPipelineDesk.toString(),activity:renderActivityRow.toString(),badges:createCreatorBadges.toString(),adapters,catalog:pipelineCatalog});
  const results=await p.evaluate(async ids=>{const {enter,settle,host,check,writes}=fixture,errors=[],views=['dashboard','handoffs','assignments','recovery','quality','review','analytics'];let checked=0;for(const id of ids){await enter(id,'dashboard');const record=host.querySelector('[data-universal-run="fixture-run-'+id+'"]');if(!record){errors.push(id+' missing selection');continue}record.click();await settle();for(const view of views){await enter(id,view);if(!host.querySelector('.pipeline-run-summary'))errors.push(id+'/'+view+' missing selected summary');if(id==='e-commerce'&&view==='dashboard'&&!host.textContent.includes('Shopify store review'))errors.push('E-commerce dashboard is missing internal Shopify review');if(view==='quality'){host.querySelector('button[data-universal-action="report"]')?.click();await settle();if(!host.querySelector('.universal-report-body'))errors.push(id+'/'+view+' missing report');}const found=check();if(found.length)errors.push(...found.map(e=>id+'/'+view+': '+e));checked++;}}
   return {errors:errors.slice(0,40),errorCount:errors.length,checked,writes:writes.length}},pipelineCatalog.pipelines.map(p=>p.id));
  assert.equal(results.checked,105);assert.equal(results.writes,0);assert.deepEqual(browserErrors,[]);assert.equal(results.errorCount,0,JSON.stringify(results.errors,null,2));
  if(process.env.PIPELINE_SCREENSHOT_DIR){await p.evaluate(async()=>{await fixture.enter('research','dashboard');fixture.host.querySelector('[data-universal-run="fixture-run-research"]')?.click();await fixture.settle();document.getElementById('framework-heading').textContent='Deep Research';document.getElementById('heading').textContent='Dashboard';document.getElementById('sync').textContent='Offline layout fixture';});await p.screenshot({path:process.env.PIPELINE_SCREENSHOT_DIR+'/generic-dashboard-'+width+'.png',fullPage:true});}
  console.log('PASS '+width+'px: 15 workflows × 7 selected generic views; canonical run picker, all report/action rows within pane, no overlap or horizontal overflow; zero writes.');await p.close();
 }
}finally{await browser.close()}
