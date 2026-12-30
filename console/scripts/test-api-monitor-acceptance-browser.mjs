// Independent actual-browser acceptance fixture for the deployed Console API Monitor.
// All HTTP is intercepted; no real provider, authentication, email or mutation.
// CONSOLE_API_CHROMIUM=/usr/bin/chromium node scripts/test-api-monitor-acceptance-browser.mjs
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {client,lockClient} from '../worker/studio-client.js';
import {page as studioPage} from '../worker/studio-page.js';
import {agentIcon} from '../worker/agent-icons.js';
const binary=process.env.CONSOLE_API_CHROMIUM||process.env.DISCORD_SETTINGS_CHROMIUM;
if(!binary){console.log('Set CONSOLE_API_CHROMIUM for actual Console API Monitor browser acceptance.');process.exit(0)}
assert(!/\b(?:ensureGatewayStatus|gatewayAction|gatewayCard)\b/.test(client),'Disabled gateway client handlers must be retired');
const expectedLabels=["Cloudflare", "Oracle Cloud", "Neon", "Google Drive", "Auth0", "GitHub", "GitLab", "PyPI", "Composio", "Google Cloud APIs", "Hugging Face", "YouTube", "vidIQ", "Instagram", "TikTok", "GoatCounter", "UptimeRobot", "Google Analytics", "Sentry", "Discord", "Gmail"];
const expectedUrls=["https://dash.cloudflare.com/", "https://cloud.oracle.com/", "https://console.neon.tech/", "https://drive.google.com/drive/my-drive", "https://manage.auth0.com/", "https://github.com/settings/developers", "https://gitlab.com/dashboard/projects", "https://pypi.org/manage/project/pidailey/releases/", "https://dashboard.composio.dev/", "https://console.cloud.google.com/apis/dashboard", "https://huggingface.co/settings/tokens", "https://studio.youtube.com/", "https://app.vidiq.com/", "https://developers.facebook.com/apps/", "https://developers.tiktok.com/apps/", "https://subhajit.goatcounter.com/", "https://dashboard.uptimerobot.com/", "https://analytics.google.com/analytics/web/", "https://sentry.io/organizations/", "https://discord.com/developers/applications", "https://mail.google.com/"];
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({executablePath:binary,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
const origin='https://fixture.invalid',profile='googledrive_synthetic_owner',email='private-fixture@example.test',driveEmail='private-drive@example.test',guildId='123456789012345678',channelId='123456789012345679';
const category=['run_connected','stage_completed','handoff','approval_waiting','workflow_complete'];
const observed=()=>new Date().toISOString();
function dataset(){const t=observed(),day=t.slice(0,10);return {status:'ok',checkedAt:t,window:{todayUTC:day,start:t,end:t},workers:{count:2,today:{requests:4,errors:0,subrequests:5},last24h:{requests:4,errors:0,subrequests:5,cpuP50Ms:1,cpuP99Ms:2},studio:{requests:3,errors:0}},d1:{count:1,storageBytes:128,days:[{date:day,database:'fixture',readQueries:1,writeQueries:2,rowsRead:3,rowsWritten:4,p90Ms:1}]},build:{has_reached_build_minutes_limit:false},composioUsage:{source:'dashboard_observation',observedAt:t,accounts:[{id:'account-1',observedAt:t,toolCallsTotal:42,toolCallsPeriod:'current_billing_period',walletBalanceUsdCents:0,platform:{plan:'Hobby',monthlyToolCallLimit:100}}]},composioAccountIdentities:[{id:'account-1',email}],driveProviderObservations:{source:'drive_storage_quota_verified',period:'point_in_time',observedAt:t,accounts:[{id:'drive-1',email:driveEmail,observedAt:t,status:'observed',stale:false,limitBytes:1000,usageBytes:10,usageInDriveBytes:8,usageInDriveTrashBytes:2}]},providerCapabilities:{schema:1,items:[{id:'neon',status:'unavailable',reason:'Project-scoped quota source not configured.',observedAt:null,connectionStatus:'unknown',connectionObservedAt:null,connectionStale:false}]},providerObservations:{schema:1,observedAt:t,github:{source:'github_oauth_rate_limit',period:'current_rate_limit_window',observedAt:t,buckets:{core:{limit:100,used:3,remaining:97,resetAt:new Date(Date.now()+3600000).toISOString(),status:'observed',stale:false}}},vidiq:{source:'vidiq_credit_balance',period:'current_credit_balance',observedAt:t,type:'limited',totalCredits:12,renewableCredits:7,maxRenewableCredits:10,addOnCredits:5,maxAddOnCredits:10,status:'observed',stale:false}}};}
try{
 for(const width of [1280,390,320]){
  let role='full',holdNext=false,release=null;const traffic=[],errors=[];const context=await browser.newContext({viewport:{width,height:840},serviceWorkers:'block'});const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());if(u.origin!==origin){traffic.push({path:u.href,method:route.request().method()});return route.abort()}
   const path=u.pathname,method=route.request().method();
   if(path==='/')return route.fulfill({contentType:'text/html',body:studioPage});
   if(path==='/app.js')return route.fulfill({contentType:'application/javascript',body:client+lockClient});
   const icon=agentIcon('GET',path);if(icon)return route.fulfill({contentType:'image/png',body:Buffer.from(await icon.arrayBuffer())});
   if(path.startsWith('/api/'))traffic.push({path,method});
   if(path==='/api/dashboard')return route.fulfill({json:{account:profile,actorProfile:profile,role,access:'drive',profiles:[{id:profile,label:'Synthetic account'}],workspace:{runs:[],syncedAt:observed()},events:[]}});
   if(path==='/api/cloudflare-stats'){const fixture=dataset();if(holdNext){holdNext=false;await new Promise(r=>{release=r})}return route.fulfill({json:fixture})}
   if(path==='/api/discord/notifications')return route.fulfill({json:{ready:true,registrationReady:true,registration:'registered',registrationRetryAt:null,config:{generation:1,linked:true,guildId:role==='full'?guildId:null,channelId:role==='full'?channelId:null,enabled:true,detailsEnabled:true,categories:category,last30Days:{accepted:2,pending:0,sending:0,failed:0,cancelled:0,uncertain:0}}}});
   if(path==='/api/pipelines')return route.fulfill({json:{source_head:'a'.repeat(40),catalog:{pipelines:[]},runs:[]}});
   if(path==='/api/native-sync')return route.fulfill({json:{sources:[]}});
   if(path==='/api/session')return route.fulfill({json:{}});
   return route.fulfill({status:404,body:''});
  });
  await page.goto(origin+'/?view=api');
  await page.locator('#provider-directory-title').waitFor();
  const tile=id=>page.locator('[data-api-provider="'+id+'"] > summary');
  assert.equal(await page.locator('[data-api-provider][open]').count(),0);
  const waitInfra=()=>page.waitForFunction(()=>document.querySelector('#body')?.textContent.includes('42')&&document.querySelector('#refreshApiUsage')&&!document.querySelector('#refreshApiUsage').disabled);
  // Ensure the actual explicit refresh handler still reads saved observations only.
  const inspect=async()=>page.evaluate(()=>{
   const body=document.querySelector('#body'),dir=body.querySelector('.provider-directory'),links=[...dir.querySelectorAll('.provider-directory-dashboard')].map(a=>({label:a.closest('[data-api-provider]').querySelector('.provider-directory-name').innerText.trim(),href:a.getAttribute('href'),target:a.target,rel:a.rel,policy:a.referrerPolicy}));
   const rect=dir.getBoundingClientRect(),groups=[...dir.querySelectorAll('.provider-directory-group')],tileBoxes=[...dir.querySelectorAll('.provider-directory-tile')].map(t=>{const b=t.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height,overflow:t.scrollWidth>t.clientWidth+1}});const images=[...dir.querySelectorAll('img')],geometry={tilesFit:tileBoxes.every(t=>t.left>=rect.left-1&&t.right<=rect.right+1&&Math.abs(t.height-54)<=1&&!t.overflow),overlap:tileBoxes.some((a,i)=>tileBoxes.slice(i+1).some(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)),logos:images.length,decoded:images.every(i=>i.complete&&i.naturalWidth>0),headings:groups.every(g=>{const h=g.querySelector('h3'),s=getComputedStyle(h),grid=g.querySelector('.provider-directory-grid');return parseFloat(s.fontSize)<=12&&s.color===getComputedStyle(dir.querySelector('.provider-directory-label')).color&&getComputedStyle(grid).display==='grid'})};return {geometry,last:body.lastElementChild===dir,heading:dir.querySelector('h2').innerText,groups:[...dir.querySelectorAll('.provider-directory-group')].map(g=>({label:g.querySelector('h3').innerText,tiles:[...g.querySelectorAll('.provider-directory-name')].map(n=>n.innerText)})),links,overflow:document.documentElement.scrollWidth>innerWidth+1||dir.scrollWidth>dir.clientWidth+1||rect.left< -1||rect.right>innerWidth+1,body:body.textContent};
  });
  let p=await inspect();assert.equal(p.heading,'APIs');assert.equal(p.last,true);assert.equal(p.overflow,false);assert.deepEqual(p.geometry,{tilesFit:true,overlap:false,logos:21,decoded:true,headings:true});assert.deepEqual(p.groups.map(g=>[g.label,g.tiles]),[["Infrastructure", ["Cloudflare", "Oracle Cloud"]], ["Database & storage", ["Neon", "Google Drive"]], ["Identity", ["Auth0"]], ["Development", ["GitHub", "GitLab", "PyPI"]], ["APIs & automation", ["Composio", "Google Cloud APIs"]], ["AI models", ["Hugging Face"]], ["Content", ["YouTube", "vidIQ", "Instagram", "TikTok"]], ["Monitoring", ["GoatCounter", "UptimeRobot", "Google Analytics", "Sentry"]], ["Communications", ["Discord", "Gmail"]]]);assert.deepEqual(p.links.map(a=>a.label),expectedLabels);assert.deepEqual(p.links.map(a=>a.href),expectedUrls);
  for(const a of p.links){const u=new URL(a.href);assert.equal(u.protocol,'https:');assert(!u.username&&!u.password&&!u.search&&!u.hash);assert(!a.href.includes(email)&&!a.href.includes(driveEmail)&&!a.href.includes(guildId)&&!a.href.includes(channelId));assert.equal(a.target,'_blank');assert(a.rel.includes('noopener')&&a.rel.includes('noreferrer'));assert.equal(a.policy,'no-referrer')}
  assert(!p.body.includes('AI Gateway'));assert(!p.body.includes('Drive · Gmail · Sheets · Calendar · Docs'));
  // Native summary acts as a disclosure, not an external link. Keyboard and
  // pointer both reveal only that provider’s already scoped observation.
  await tile('neon').focus();await tile('neon').press('Enter');assert.equal(await page.locator('[data-api-provider="neon"][open]').count(),1);
  await tile('neon').click();assert.equal(await page.locator('[data-api-provider="neon"][open]').count(),0);
  await tile('composio').click();await waitInfra();
  await page.locator('#refreshApiUsage').click();await waitInfra();
  assert.equal(await page.locator('[data-api-provider="composio"][open]').count(),1);
  assert((await page.locator('[data-api-provider="composio"]').innerText()).includes(email));
  assert(!(await page.locator('[data-api-provider="github"]').innerText()).includes('GitHub · API rate windows'));
  await tile('google-drive').click();assert((await page.locator('[data-api-provider="google-drive"]').innerText()).includes(driveEmail));
  await tile('neon').click();assert((await page.locator('[data-api-provider="neon"]').innerText()).includes('Project-scoped quota source not configured.'));
  p=await inspect();assert(p.body.includes(email)&&p.body.includes(driveEmail));
  assert(p.body.includes('Cloudflare usage')&&p.body.includes('GitHub · API rate windows')&&p.body.includes('vidIQ · credit balance')&&p.body.includes('Google Drive · storage quota'));
  await tile('discord').click();await page.locator('[data-discord-action="check"]').click();await page.locator('#discord-notice-enabled').waitFor();
  assert.equal(await page.locator('[data-discord-category]').count(),6);assert.equal(await page.locator('[data-discord-action="apply"]').isEnabled(),true);assert((await page.locator('#body').innerText()).includes(guildId));assert((await page.locator('#body').innerText()).includes(channelId));
  // Former standalone Discord layout fixture now runs against the actual
  // authenticated API Monitor card, including the legacy five-category setup.
  const discordGeometry=await page.locator('[data-api-provider="discord"]').evaluate(card=>{
   const box=card.getBoundingClientRect(),labels=[...card.querySelectorAll('label')],issues=[];
   for(const label of labels){
    const caption=label.querySelector('span'),checkbox=label.querySelector('input');if(!caption||!checkbox)continue;
    const row=label.getBoundingClientRect(),text=caption.getBoundingClientRect(),input=checkbox.getBoundingClientRect();
    if(row.left<box.left||row.right>box.right+1||label.scrollWidth>label.clientWidth+2)issues.push('row overflow '+label.textContent);
    if(Math.min(text.right,input.right)-Math.max(text.left,input.left)>1&&Math.min(text.bottom,input.bottom)-Math.max(text.top,input.top)>1)issues.push('overlap '+label.textContent);
    if(input.left<row.left||input.right>row.right+1)issues.push('checkbox outside '+label.textContent);
   }
   return {width:innerWidth,document:document.documentElement.scrollWidth,cardOverflow:card.scrollWidth>card.clientWidth+2,issues,selected:[...card.querySelectorAll('[data-discord-category]:checked')].map(e=>e.dataset.discordCategory),labels:[...card.querySelectorAll('[data-discord-category]')].map(e=>e.parentElement.textContent)};
  });
  assert.equal(discordGeometry.document,discordGeometry.width,JSON.stringify(discordGeometry));assert.equal(discordGeometry.cardOverflow,false,JSON.stringify(discordGeometry));assert.deepEqual(discordGeometry.issues,[],JSON.stringify(discordGeometry));
  assert.deepEqual(discordGeometry.selected,category);assert.equal(discordGeometry.labels.at(-1),'Authentication successful');assert.equal(discordGeometry.labels.length,6);
  // Actual tab routing wipes ephemeral Discord data; reopening never requests a disabled provider.
  assert.equal(await page.evaluate(()=>navigateConsoleTab('select')),true);assert.equal(await page.locator('#provider-directory-title').count(),0);assert.equal(await page.evaluate(()=>navigateConsoleTab('api')),true);await page.locator('#provider-directory-title').waitFor();assert.equal(await page.locator('#discord-notice-enabled').count(),0);
  await tile('composio').click();await waitInfra();
  await page.locator('#refreshApiUsage').click();await waitInfra();
  // Inject a late Full snapshot while the actual dashboard role is downgraded.
  holdNext=true;await page.locator('#refreshApiUsage').click();await page.waitForFunction(()=>document.querySelector('#refreshApiUsage').disabled);for(let i=0;i<40&&!release;i++)await new Promise(r=>setTimeout(r,20));assert.equal(typeof release,'function');
  role='read_only';await page.evaluate(()=>refresh());release();release=null;await page.locator('#provider-directory-title').waitFor();await page.locator('#refreshApiUsage').click();await waitInfra();p=await inspect();assert.equal(p.last,true);assert(!p.body.includes(email)&&!p.body.includes(driveEmail));
  await tile('discord').click();await page.locator('[data-discord-action="check"]').click();await page.locator('#discord-notice-enabled').waitFor();assert.equal(await page.locator('[data-discord-action="apply"]').isDisabled(),true);assert.equal(await page.locator('[data-discord-action="test"]').isDisabled(),true);assert.equal(await page.locator('[data-discord-action="delete"]').isDisabled(),true);assert(!(await page.locator('#body').innerText()).includes(guildId));assert(!(await page.locator('#body').innerText()).includes(channelId));
  const beforeNone=traffic.filter(x=>x.path==='/api/cloudflare-stats').length;role='none';await page.evaluate(()=>refresh());assert.equal(await page.evaluate(()=>navigateConsoleTab('api')),false);assert.equal(await page.locator('#provider-directory-title').count(),0);assert.equal(traffic.filter(x=>x.path==='/api/cloudflare-stats').length,beforeNone);
  assert(traffic.some(x=>x.path==='/api/cloudflare-stats'));assert(traffic.some(x=>x.path==='/api/discord/notifications'));assert(!traffic.some(x=>/gateway/i.test(x.path)||x.method!=='GET'||x.path.startsWith('https://')));assert.deepEqual(errors,[]);assert.equal((await page.locator('#body').innerText()).includes('AI Gateway'),false);
  console.log('PASS Chromium '+width+'px actual API Monitor open/reopen/refresh, fixed final directory, Full→Read-only→None, late snapshot rejection, legacy Discord selection + checkbox layout, role-scoped controls, zero gateway/provider/mutation requests.');
  await context.close();
 }
}finally{await browser.close()}
