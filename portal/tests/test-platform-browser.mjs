// Real emitted Portal + Console clients, synthetic identities/bytes only; no live service requests.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {page as portalPage,client as portalClient,css} from '../worker/page.js';
import {page as consolePage} from '../../console/worker/studio-page.js';
import {client as consoleClient,lockClient} from '../../console/worker/studio-client.js';
import {SERVICES} from '../worker/platform-engine.js';
const binary=process.env.PLATFORM_UI_CHROMIUM;
if(!binary){console.log('Set PLATFORM_UI_CHROMIUM to run the synthetic end-to-end browser fixture.');process.exit(0)}
const {chromium}=createRequire(import.meta.url)('playwright'),browser=await chromium.launch({executablePath:binary,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
const origin='http://localhost:9876',jobId='b8d436a9-9bb6-4964-b7d9-2738dfe2818c',account='account-lab-01',member='a'.repeat(22);
const projection=role=>({platform_role:role,capabilities:{use_workspace:true,view_technical:role!=='user',manage_technical:role!=='user',manage_admins:role==='owner'}});
const nonHtml=['/api/profile','/api/pipelines','/api/run-lifecycle','/api/session','/api/run-creators','/api/native-sync','/api/resources','/api/profile/username'];
function inspect(page){const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(4500);return errors}
async function bounds(page,sel){assert(await page.locator(sel).evaluate(el=>el.scrollWidth<=el.clientWidth+2),'no horizontal content overflow')}
try{
 for(const width of [1280,390,320]){const context=await browser.newContext({viewport:{width,height:850},isMobile:width<761,hasTouch:width<761,reducedMotion:'reduce',serviceWorkers:'block'}),page=await context.newPage(),errors=inspect(page),traffic=[],writes=[];let role='user',access='full',file=null,job=null,trigger=null,currentRole='user';
  page.on('dialog',d=>d.accept());await page.route('**/*',async r=>{const u=new URL(r.request().url()),p=u.pathname,m=r.request().method(),json=(j,status=200)=>r.fulfill({status,json:j});if(u.origin!==origin){errors.push('Unexpected external request');return r.abort()}traffic.push([p,m]);
   if(p==='/')return r.fulfill({contentType:'text/html',body:portalPage});if(p==='/app.js')return r.fulfill({contentType:'application/javascript',body:portalClient});if(p==='/style.css')return r.fulfill({contentType:'text/css',body:css});
   if(p==='/api/workspace')return json({status:'approved',email:account+'@example.invalid',access,...projection(role),runs:[]});
   if(p==='/api/platform/services')return json({services:SERVICES,triggers:['manual','daily_utc','webhook'],can_run:access==='full',can_create_triggers:access==='full'});
   if(p==='/api/platform/jobs'&&m==='POST'){const b=r.request().postDataJSON();writes.push([p,b]);job={id:jobId,revision:1,status:'succeeded',label:'Text statistics',steps:[{id:'main',service:'text.stats',status:'succeeded'}],output:{words:2},created_at:'2026-01-02T00:00:00Z'};return json({job,replayed:false})}
   if(p==='/api/platform/jobs')return json({jobs:job?[job]:[]});if(p==='/api/platform/jobs/'+jobId)return json({job});
   if(p==='/api/platform/triggers'&&m==='POST'){const b=r.request().postDataJSON();writes.push([p,b]);trigger={id:jobId,kind:b.kind,enabled:true,revision:1,path:'/api/platform/hooks/'+jobId};return json({trigger,signing_secret:'fixture-only-signing-secret'})}if(p==='/api/platform/triggers')return json({triggers:trigger?[trigger]:[]});
   if(p==='/api/platform/files')return json({files:file?[file]:[],next_cursor:null,max_file_bytes:1048576,uploads_available:true});
   if(p==='/api/platform/files/uploads'){const b=r.request().postDataJSON();writes.push([p,b]);file={...b,id:jobId,revision:1,state:'reserved',owned:true};return json({file},201)}
   if(p==='/api/platform/files/'+jobId+'/content'&&m==='PUT'){assert.equal(r.request().postDataBuffer().toString(),'abc');file.state='ready';return json({file})}
   if(p==='/api/platform/files/'+jobId+'/shares'&&m==='GET')return json({revision:1,recipients:[]});
   if(p==='/api/platform/files/'+jobId+'/shares'&&m==='POST'){writes.push([p,r.request().postDataJSON()]);return json({file})}
   if(p==='/api/platform/admins'&&m==='POST'){assert.equal(role,'owner');const b=r.request().postDataJSON();writes.push([p,b]);currentRole=b.role;return json({ok:true,platform_role:b.role,revision:2})}
   if(p==='/api/platform/admins'&&role==='owner')return json({accounts:[{id:member,email:'member@example.invalid',platform_role:currentRole,revision:1}],next:null});
   if(nonHtml.includes(p))return json(p==='/api/profile'?{username:'fixture'}:p==='/api/pipelines'?{catalog:{pipelines:[]},runs:[]}:{});
   return r.fulfill({status:404,body:''})
  });
  const switchTo=async name=>{await page.evaluate(name=>setView(name),name)};
  await page.goto(origin+'/?section=services');await page.getByRole('button',{name:/Text statistics/}).waitFor();await bounds(page,'[data-platform-view]');
  assert.equal(await page.getByRole('button',{name:/Short, Video and Clip/}).count(),1);assert.equal(await page.locator('#nav-platform-admins').isVisible(),false);
  await page.getByRole('button',{name:/Text statistics/}).click();await page.getByLabel('Text',{exact:true}).fill('local fixture');await page.getByRole('button',{name:'Run service'}).click();await page.getByLabel('Run output').waitFor();assert.match(await page.getByLabel('Run output').textContent(),/"words": 2/);assert.equal(writes[0][1].input,'local fixture');assert.match(writes[0][1].idempotency_key,/^[a-f0-9-]{36}$/);
  await switchTo('select');await page.getByRole('button',{name:/Format JSON/}).click();await page.getByLabel('JSON',{exact:true}).fill('{"sample":true}');await page.getByLabel('Trigger',{exact:true}).selectOption('webhook');await page.getByRole('button',{name:'Create trigger'}).click();await page.getByText('Show one-time signing secret').click();assert(await page.getByText('fixture-only-signing-secret').isVisible());
  await switchTo('files');await page.getByRole('button',{name:'Upload file'}).click();assert.equal(await page.getByText('fixture-only-signing-secret').count(),0);await page.locator('input[type=file]').setInputFiles({name:'test.txt',mimeType:'text/plain',buffer:Buffer.from('abc')});await page.getByRole('button',{name:'Upload',exact:true}).click();await page.getByRole('button',{name:/test.txt/}).click();assert.equal(await page.getByRole('link',{name:'Download'}).getAttribute('href'),'/api/platform/files/'+jobId+'/content');await page.getByText('Sharing',{exact:true}).click();await page.getByText('Not shared.').waitFor();await page.getByLabel('Verified member email').fill('person@example.invalid');await page.getByRole('button',{name:'Share file',exact:true}).click();await page.getByRole('button',{name:/test.txt/}).waitFor();assert(writes.some(([p,b])=>p.endsWith('/shares')&&b.recipient_email==='person@example.invalid'&&b.revision===1));await bounds(page,'[data-platform-view]');
  assert(!traffic.some(([p])=>['/api/platform/admins','/api/resources','/api/platform/models'].includes(p)));role='owner';await page.goto(origin+'/?section=admins');await page.getByRole('button',{name:'Grant Admin'}).click();await page.getByRole('button',{name:'Remove Admin'}).waitFor();assert(writes.some(([p,b])=>p.endsWith('/admins')&&b.account_id===member&&b.confirmed&&b.expected_revision===1));
  role='user';access='read_only';await page.reload();await page.getByRole('button',{name:/Text statistics/}).click();await page.getByText('Read-only access.').waitFor();assert.equal(await page.getByRole('button',{name:'Run service'}).count(),0);assert.deepEqual(errors,[]);console.log('PASS: Portal '+width+'px native Video catalogue; verified service payload/output, one-time webhook display, upload/download/share, Owner grant, User and read-only gates.');await context.close()
 }
 const cx=await browser.newContext({viewport:{width:390,height:840},serviceWorkers:'block'}),page=await cx.newPage(),errors=inspect(page),calls=[];let role='admin',workflow='read_only',monitor='full';page.on('dialog',d=>d.accept());
 await page.route('**/*',r=>{const u=new URL(r.request().url()),p=u.pathname;if(u.origin!==origin){errors.push('External Console request');return r.abort()}calls.push(p);if(p==='/')return r.fulfill({contentType:'text/html',body:consolePage});if(p==='/app.js')return r.fulfill({contentType:'application/javascript',body:consoleClient+lockClient});
  if(p==='/api/dashboard')return r.fulfill({json:{account,actorProfile:account,role:workflow,access:'drive',monitorAccess:monitor,...projection(role),profiles:[{id:account,label:'Fixture'}],workspace:{runs:[]},events:[]}});
  if(p==='/api/platform/models')return r.fulfill({json:{brokerConfigured:true,executionReady:false,references:[{id:'my-provider',provider:'openai',type:'byok',models:['fixture-model']}],catalog:[],config:{revision:0,profiles:[]}}});
  return r.fulfill({json:{}})
 });
 await page.goto(origin+'/?app=pidailey&view=runtimes');await page.getByRole('button',{name:'Register profile'}).waitFor();assert(!await page.getByRole('button',{name:'Register profile'}).isDisabled());assert(await page.getByLabel('Register my provider credential reference.',{exact:false}).isVisible());await page.getByRole('button',{name:'Register profile'}).click();assert.equal(calls.filter(x=>x==='/api/platform/models').length,1,'no mutation without BYOK consent');
 await page.evaluate(()=>navigateConsoleTab('assignments'));assert.equal(await page.evaluate(()=>technicalWrite()),false,'native workflow remains read-only');await page.evaluate(()=>navigateConsoleTab('runtimes'));await page.getByRole('button',{name:'Register profile'}).waitFor();
 role='user';workflow='full';monitor='none';await page.evaluate(()=>refresh());assert.equal(await page.getByRole('button',{name:'Register profile'}).count(),0);assert.equal(await page.evaluate(()=>viewAllowed('api')||viewAllowed('runtimes')||viewAllowed('admins')),false);assert(await page.evaluate(()=>technicalWrite()),'native full workflow grant retained');assert.deepEqual(errors,[]);await cx.close();console.log('PASS: Console read-only workflow + Admin configuration, explicit BYOK consent, native assignment isolation and role downgrade.');
}finally{await browser.close()}
