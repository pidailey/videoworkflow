// Actual Chromium layout with production controls and CSS. Synthetic saved
// settings; never contacts Discord or any external service.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {client} from '../worker/studio-client.js';
import {css} from '../worker/studio-style.js';

const binary=process.env.DISCORD_SETTINGS_CHROMIUM;
if(!binary){console.log('Set DISCORD_SETTINGS_CHROMIUM to verify actual Discord settings layout.');process.exit(0)}
const {chromium}=createRequire(import.meta.url)('playwright');
const start=client.indexOf('const discordCategoryLabels=');
const lines=client.slice(start,client.indexOf(';',start)+1);
const controlsStart=client.indexOf('const discordRegistrationLabels=');
const controlsEnd=client.indexOf('function validDiscordConfig(',controlsStart);
assert(start>=0&&controlsStart>=0&&controlsEnd>controlsStart);
const old=['run_connected','stage_completed','handoff','approval_waiting','workflow_complete'];
const ctx=vm.createContext({
  technicalRead:()=>true,technicalWrite:()=>true,canPoll:()=>true,esc:String,fmt:String,nfmt:String,
  monitorBadge:(_,label)=>'<span class="pill">'+label+'</span>',
  discordNotice:{ready:true,registrationReady:true,registration:'registered',registrationRetryAt:null,config:{generation:1,linked:true,guildId:'123456789012345678',channelId:'123456789012345679',enabled:true,detailsEnabled:true,categories:old,last30Days:{accepted:12,pending:0,sending:0,failed:0,cancelled:0,uncertain:0}}},
  discordSetupCode:null,discordNoticeBusy:false,discordNoticeMessage:'',discordDraftEnabled:true,discordDraftDetails:true,discordDraftCategories:old
});
vm.runInContext(lines+'\n'+client.slice(controlsStart,controlsEnd),ctx);
const markup=vm.runInContext('discordNotificationControls()',ctx);
const browser=await chromium.launch({executablePath:binary,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 for(const width of [1280,390,320]){
  const p=await browser.newPage({viewport:{width,height:860},deviceScaleFactor:1});
  await p.route('**/*',r=>r.abort());
  await p.setContent('<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><body><div id="workflow-shell"><main><div class="grid"><section class="card span12"><h2>Discord</h2>'+markup+'</section></div></main></div></body></html>');
  const result=await p.evaluate(()=>{
   const card=document.querySelector('.card'),box=card.getBoundingClientRect(),labels=[...card.querySelectorAll('label')],issues=[];
   for(const label of labels){
    const row=label.getBoundingClientRect(),text=label.querySelector('span').getBoundingClientRect(),input=label.querySelector('input').getBoundingClientRect();
    if(row.left<box.left||row.right>box.right+1||label.scrollWidth>label.clientWidth+2)issues.push('row overflow '+label.textContent);
    if(Math.min(text.right,input.right)-Math.max(text.left,input.left)>1&&Math.min(text.bottom,input.bottom)-Math.max(text.top,input.top)>1)issues.push('overlap '+label.textContent);
    if(input.left<row.left||input.right>row.right+1)issues.push('checkbox outside '+label.textContent);
   }
   return {width:innerWidth,document:document.documentElement.scrollWidth,cardOverflow:card.scrollWidth>card.clientWidth+2,issues,selected:[...card.querySelectorAll('[data-discord-category]:checked')].map(e=>e.dataset.discordCategory),labels:[...card.querySelectorAll('[data-discord-category]')].map(e=>e.parentElement.textContent)}
  });
  assert.equal(result.document,width,JSON.stringify(result));assert.equal(result.cardOverflow,false,JSON.stringify(result));assert.deepEqual(result.issues,[],JSON.stringify(result));
  assert.deepEqual(result.selected,old);assert.equal(result.labels.at(-1),'Authentication successful');assert.equal(result.labels.length,6);
  await p.close();console.log('PASS Discord notification settings layout at '+width+'px');
 }
}finally{await browser.close()}
