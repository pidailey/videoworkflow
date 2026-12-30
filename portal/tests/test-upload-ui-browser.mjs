import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {page as markup,client,css,brandPng} from '../worker/page.js';
import {googleSansAsset} from '../worker/google-sans.js';
import {providerDirectory} from '../worker/provider-directory.js';
import {uploadProviderLogos} from '../worker/upload-ui.js';
import {finalReviewPresentation} from '../worker/final-review-ui.js';
const logos=uploadProviderLogos(providerDirectory());
assert.deepEqual(Object.keys(logos).sort(),['facebook','instagram','tiktok','youtube']);
for(const png of Object.values(logos))assert.equal(Buffer.from(png,'base64').subarray(1,4).toString(),'PNG');
assert(markup.includes('id="nav-upload"')&&client.includes('const createUploadUI='));
assert.doesNotThrow(()=>new Function(client));
const csp=readFileSync(new URL('../worker/index.js',import.meta.url),'utf8').match(/'content-security-policy':"([^"]+)"/)?.[1];
assert(csp&&csp.split('; ').includes('frame-src https://drive.google.com')&&csp.includes("connect-src 'self'"),'only canonical Google Drive framing, no remote fetch capability');
const native=(name,format,status,terminal,mode=false,route)=>{const version={short:7,clip:9,video:8}[format],order=format==='clip'?['01-autoclip','02-upload']:route==='topic'?['01-research','02-storyboard','03-voiceover','04-assembly','05-render','06-upload']:['01-reference','02-voiceover','03-production','04-upload'],agents=format==='clip'?['Muse','Claude']:route==='topic'?['Gemini','ChatGPT','Gemini','ChatGPT','ChatGPT','Claude']:['ChatGPT','Gemini','ChatGPT','Claude'];return {name,format,version,...(route?{route}:{}),revision:7,...(status?{final_review:status}:{}),...(mode?{publication:{mode:'review'}}:{}),steps:order.map((id,i)=>({id,state:i===order.length-1?terminal:'done',agent:agents[i],required_agent:agents[i],deps:i?[order[i-1]]:[]}))}};
const pending=native('pending-review','short','pending','pending'),verified=native('review-verified','clip','verified','done',true),unverified=native('review-unverified','video','unverified','done',true,'topic'),legacyDone=native('legacy-upload-done','clip',null,'done'),legacyClaimed=native('legacy-upload-claimed','short',null,'claimed'),nativeRuns=[pending,verified,unverified,legacyDone,legacyClaimed];
assert.equal(finalReviewPresentation(pending).state,'pending');
assert.equal(finalReviewPresentation(verified).verified,true);
assert.equal(finalReviewPresentation(unverified).state,'blocked');
assert.equal(finalReviewPresentation(legacyDone),null);
assert.equal(finalReviewPresentation(legacyClaimed),null);
assert.equal(finalReviewPresentation(pending,'03-production'),null);
assert.equal(finalReviewPresentation({...pending,format:'custom'}),null);
assert.equal(finalReviewPresentation({...legacyDone,final_review:'bad'}),null);
assert.equal(finalReviewPresentation({...legacyDone,publication:{mode:'review'}}).state,'blocked');
const assignmentPlan=run=>({ok:true,mode:'shadow',run_id:run.name,workflow_version:run.version,...(run.route?{workflow_route:run.route}:{}),plan_revision:1,source_revision:run.revision,source_head:'a'.repeat(40),fresh:true,manual_available:false,layers:run.steps.map(s=>({layer_id:s.id,assignments:[{assignment_id:s.id,step_id:s.id,state:s.state,required_agent:s.required_agent,effective_agent:s.agent,canonical_agent:s.agent,planned_agent:null,shadow_state:null,deps:s.deps,selection_state:'authorized',selection_revision:1,requires_canonical_review:false,eligible_agents:[]}]}))});
const executablePath=process.env.PORTAL_UPLOAD_CHROMIUM;
if(!executablePath){console.log('PASS static upload assets/client; set PORTAL_UPLOAD_CHROMIUM for actual browser.');process.exit(0)}
const require=createRequire(import.meta.url),{chromium}=require('playwright');
const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const origin='http://localhost:9876',errors=[],head='a'.repeat(40),driveId='fixture-private-file-1234567890',drivePreview='https://drive.google.com/file/d/'+driveId+'/preview',driveView='https://drive.google.com/file/d/'+driveId+'/view',driveDownload='https://drive.google.com/uc?export=download&id='+driveId;
const item={run:'owner-video-'+('long-'.repeat(12)),format:'video',revision:7,creation_instance:'b'.repeat(32),source_head:head,final_output_recorded:true,review_recorded:true,final_approval_recorded:true,review_verified:false,final_approved:false,media_available:false,preview_url:'https://external.invalid/exfiltrate',upload_available:true,reason:'upload_review_required'};
const second={...item,run:'fixture-reviewed-output',review_verified:true,final_approved:true,format:'clip',reason:'verified_media_receipt_missing'};
try{
 for(const width of [1280,390,320]){
  let uploadRequests=0,role='full',owner='fixture@example.invalid',hold=null,release=null,mode='pending',mutationCount=0,metadataRequests=[],holdMeta=false,releaseMeta=null,metadataMode='valid',mediaRequests=[],mediaMode='bad-url',holdMedia=false,releaseMedia=null,previewRequests=0,socialEnabled=false,socialRequests=0;
  const page=await browser.newPage({viewport:{width,height:900},deviceScaleFactor:1,reducedMotion:'reduce',isMobile:width<761,hasTouch:width<761});
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url()),p=url.pathname;
   if(url.href===drivePreview&&route.request().method()==='GET'){previewRequests++;return route.fulfill({status:200,contentType:'text/html',body:'<p>Provider preview fixture.</p>'})}
   if(url.origin!==origin){errors.push('unexpected external '+url.origin);return route.abort()}
   const fill=(body,type='application/json',status=200)=>route.fulfill({status,contentType:type,body:typeof body==='string'||Buffer.isBuffer(body)?body:JSON.stringify(body)});
   if(p==='/api/upload/media'){
    assert.equal(route.request().method(),'POST');
    const payload=route.request().postDataJSON();mediaRequests.push(payload);
    const grant=payload.action==='grant-reader';assert(['inspect','grant-reader'].includes(payload.action));
    assert.deepEqual(payload,{run:second.run,creation_instance:second.creation_instance,expected_head:second.source_head,expected_revision:second.revision,action:payload.action,...(grant?{confirmed:true}:{})});
    const responseMode=mediaMode;
    if(holdMedia)await new Promise(r=>{releaseMedia=r});
    const base={run:second.run,creation_instance:second.creation_instance,source_head:second.source_head,revision:second.revision};
    try{
     if(responseMode==='grant-error'&&grant)return await fill({},'application/json',503);
     if(responseMode==='reader-required'||responseMode==='grant-error')return await fill({...base,state:'reader_required'});
     if(responseMode==='missing')return await fill({...base,state:'missing'});
     if(responseMode==='bad-url')return await fill({...base,state:'ready',preview_url:'https://evil.invalid/file/d/'+driveId+'/preview',view_url:driveView,download_url:driveDownload});
     return await fill({...base,state:'ready',filename:'reviewed-output.mp4',preview_url:drivePreview,view_url:driveView,download_url:driveDownload});
    }catch{return}
   }
   if(p==='/api/upload/metadata'){
    assert.equal(route.request().method(),'POST');
    const payload=route.request().postDataJSON();metadataRequests.push(payload);
    assert.deepEqual(payload,{run:second.run,creation_instance:second.creation_instance,expected_head:second.source_head,expected_revision:second.revision});
    if(holdMeta)await new Promise(r=>{releaseMeta=r});
    const output={run:second.run,creation_instance:second.creation_instance,source_head:second.source_head,revision:second.revision,metadata:{title:'Fixture reviewed title',description:'First line\n<img src="https://external.invalid/fetch" onerror="alert(1)">',tags:['reviewed tag','test'],summary:'Verified private summary.'}};
    if(metadataMode==='mismatch')output.revision++;
    try{return await fill(output)}catch{return}
   }
   if(route.request().method()!=='GET'){mutationCount++;return fill({},'application/json',405)}
   if(p==='/')return route.fulfill({status:200,contentType:'text/html',headers:{'content-security-policy':csp},body:markup});
   if(p==='/app.js')return fill(client,'application/javascript');
   if(p==='/style.css')return fill(css,'text/css');
   if(p.startsWith('/fonts/')){const asset=googleSansAsset(new Request(url));if(asset)return fill(Buffer.from(await asset.arrayBuffer()),'font/woff2')}
   if(p.endsWith('.png'))return fill(Buffer.from(brandPng,'base64'),'image/png');
   if(p==='/api/workspace')return fill({status:'approved',email:owner,access:role,runs:nativeRuns,runFreshness:{verified:true,source_head:head}});
   if(p==='/api/assignment-plan'){const run=nativeRuns.find(r=>r.name===url.searchParams.get('run'));if(run)return fill(assignmentPlan(run));}
   if(p==='/api/profile')return fill({username:'fixture',hasAvatar:false});
   if(p==='/api/social-link/status'){socialRequests++;return fill({available:true,providers:{youtube:{state:'linked',label:'Verified channel',email_matched:true,upload_available:true,modes:['private']},tiktok:{state:'unlinked'},instagram:{state:'unavailable'},facebook:{state:'unavailable'}}})}
   if(p==='/api/upload'){
    uploadRequests++;
    const data={available:true,social_link_enabled:socialEnabled,candidates:mode==='empty'?[]:mode==='reviewed'?[item,second]:[item],providers:{youtube:{status:'verified',account_label:'Verified channel'},tiktok:{status:'unlinked'}}};
    if(hold)await new Promise(r=>{release=r});
    if(mode==='deny')return fill({},'application/json',403);
    try{return await fill(data)}catch{return}
   }
   return fill({});
  });
  await page.goto(origin+'/');
  await page.locator('.workflow-start-row[data-workflow="video"]').waitFor();
  assert.equal(uploadRequests,0,'no background publishing data');
  await page.locator('.workflow-start-row[data-workflow="video"]').click();
  await page.locator('.card-runs').waitFor();
  const finalRow=name=>page.locator('.card-runs article.run').filter({has:page.getByText(name,{exact:true})}).locator('[data-activity-step$="-upload"]');
  for(const [run,label,shown] of [[pending,'Final Review','pending'],[verified,'Final Review','done'],[unverified,'Final Review','blocked'],[legacyDone,'Upload','done'],[legacyClaimed,'Upload','claimed']]){
   const row=finalRow(run.name);assert.match(await row.locator('.activity-step-title').innerText(),new RegExp(label+'$'));assert.equal(await row.getAttribute('data-state'),shown);
  }
  assert.equal(await page.getByText('Reviewed',{exact:true}).count(),1);
  assert.match(await page.locator('.card-runs article.run').filter({has:page.getByText(unverified.name,{exact:true})}).innerText(),/Needs attention/);
  const go=async sel=>{if(width<761)await page.locator('#menu').evaluate(e=>e.click());await page.locator(sel).evaluate(e=>e.click())};
  await go('#nav-assignments');
  await page.locator('.assignment-row[data-assignment="04-upload"]').waitFor();
  assert.equal(await page.locator('.assignment-row[data-assignment="04-upload"] .assignment-step').innerText(),'Final Review');
  const select=page.locator('select[aria-label="Assignment run"]');
  await select.selectOption(unverified.name);
  await page.locator('.assignment-row[data-assignment="06-upload"]').waitFor();
  assert.equal(await page.locator('.assignment-row[data-assignment="06-upload"] .assignment-step').innerText(),'Final Review');
  assert.equal(await page.locator('.assignment-row[data-assignment="06-upload"]').getAttribute('data-assignment-state'),'blocked');
  await select.selectOption(legacyDone.name);
  await page.locator('.assignment-row[data-assignment="02-upload"]').waitFor();
  assert.equal(await page.locator('.assignment-row[data-assignment="02-upload"] .assignment-step').innerText(),'Upload');
  await go('#video-pipeline-extra [data-pipeline-tab="handoffs"]');
  await page.locator('.video-handoff-path').filter({hasText:'Final Review'}).waitFor();
  assert.equal(await page.getByText('Metadata, source and summary review · Publishing is separate.',{exact:true}).count(),1);
  await page.locator('.video-run-selector summary').click();await page.locator('.video-run-options button').filter({hasText:legacyDone.name}).click();
  await page.locator('.video-handoff-path').filter({hasText:'Upload'}).waitFor();
  assert.equal(await page.locator('.video-handoff-path').filter({hasText:'Final Review'}).count(),0);
  const open=async()=>{if(width<761)await page.locator('#menu').evaluate(e=>e.click());await page.locator('#nav-upload').evaluate(e=>e.click());await page.locator('.upload-view .upload-provider').first().waitFor()};
  await open();
  await page.getByText('Verified metadata and source review is required.',{exact:true}).waitFor();
  assert.equal(uploadRequests,1);
  assert.equal(await page.locator('#nav-upload').getAttribute('aria-current'),'page');
  assert.equal(await page.locator('.upload-view .upload-provider').count(),4);
  assert.equal(await page.locator('.upload-view .upload-provider button:disabled').count(),4);
  assert.equal(await page.locator('.upload-view .upload-provider img').count(),4);
  assert(await page.locator('.upload-view .upload-provider img').evaluateAll(xs=>xs.every(x=>x.complete&&x.naturalWidth>0)));
  assert.equal(await page.locator('.upload-view iframe,.upload-view video').count(),0,'never mount a preview URL from response');
  assert.match(await page.locator('.upload-facts').innerText(),/Recorded · not verified/);
  assert.equal(await page.getByText('Verified channel',{exact:true}).count(),1);
  // No overflow, overlapping cards, inherited typography, min targets.
  const geometry=await page.evaluate(()=>{
   const a=document.querySelector('.upload-view'),rect=a.getBoundingClientRect(),nodes=[...a.querySelectorAll('*')].filter(x=>x.getClientRects().length);
   return {doc:document.documentElement.scrollWidth,outside:nodes.filter(x=>{const b=x.getBoundingClientRect();return b.width>0&&(b.left<rect.left-1||b.right>rect.right+1)}).map(x=>x.className),cardOverflow:nodes.filter(x=>x.clientWidth>4&&x.scrollWidth>x.clientWidth+2&&!['svg','path','img','select','option'].includes(x.localName)).map(x=>x.className),font:getComputedStyle(a).fontFamily};
  });
  assert(geometry.doc<=width+1,JSON.stringify(geometry));assert.deepEqual(geometry.outside,[]);assert.deepEqual(geometry.cardOverflow,[]);assert.match(geometry.font,/Google Sans/);
  mode='reviewed';
  await page.locator('#refresh').evaluate(e=>e.click());
  await page.getByText('Private video file not yet verified.',{exact:true}).waitFor();
  assert.equal(await page.locator('.upload-output-select option').count(),2);
  assert.equal(await page.locator('.upload-output-select option:checked').textContent(),'fixture-reviewed-output · Clipped');
  assert.equal(await page.locator('.upload-view .upload-provider button:disabled').count(),4);
  assert.equal(await page.locator('.upload-view iframe,.upload-view video').count(),0);
  assert.equal(mediaRequests.length,0,'no Drive provider preflight before user requests selected output');
  await page.getByRole('button',{name:'Prepare Drive preview'}).click();
  await page.getByText('Drive video could not be verified.',{exact:true}).waitFor();
  assert.equal(await page.locator('.upload-view iframe,.upload-view .upload-preview-actions a').count(),0,'arbitrary preview rejected including ready status');
  mediaMode='reader-required';
  await page.getByRole('button',{name:'Prepare Drive preview'}).click();
  await page.getByRole('button',{name:'Grant access',exact:true}).waitFor();
  assert.equal(await page.locator('.upload-view iframe,.upload-view .upload-preview-actions a').count(),0);
  const initialGrants=mediaRequests.filter(x=>x.action==='grant-reader').length;
  await page.getByRole('button',{name:'Grant access',exact:true}).click();
  await page.getByText('Private Drive access remains until removed in Drive',{exact:false}).waitFor();
  assert.equal(mediaRequests.filter(x=>x.action==='grant-reader').length,initialGrants,'grant prompt does not mutate');
  await page.locator('.upload-preview-grant').getByRole('button',{name:'Cancel'}).click();
  assert.equal(mediaRequests.filter(x=>x.action==='grant-reader').length,initialGrants);
  mediaMode='grant-error';
  await page.getByRole('button',{name:'Grant access',exact:true}).click();
  await page.getByRole('button',{name:'Grant reader access',exact:true}).click();
  await page.getByText('Access change not confirmed. Check Drive access again.',{exact:true}).waitFor();
  assert.equal(mediaRequests.filter(x=>x.action==='grant-reader').length,initialGrants+1);
  mediaMode='reader-required';await page.getByRole('button',{name:'Prepare Drive preview'}).click();
  await page.getByRole('button',{name:'Grant access',exact:true}).waitFor();
  mediaMode='ready';await page.getByRole('button',{name:'Grant access',exact:true}).click();
  await page.getByRole('button',{name:'Grant reader access',exact:true}).click();
  const driveFrame=page.locator('.upload-view iframe');await driveFrame.waitFor();await driveFrame.scrollIntoViewIfNeeded();
  assert.equal(await driveFrame.getAttribute('src'),drivePreview);
  assert.equal(await driveFrame.getAttribute('sandbox'),'allow-scripts allow-same-origin allow-presentation');
  assert.equal(await driveFrame.getAttribute('referrerpolicy'),'no-referrer');
  assert.equal(await page.getByRole('link',{name:'Open in Drive',exact:true}).getAttribute('href'),driveView);
  assert.equal(await page.getByRole('link',{name:'Download',exact:true}).getAttribute('href'),driveDownload);
  assert.equal(mediaRequests.filter(x=>x.action==='grant-reader').length,initialGrants+2);
  await page.frameLocator('.upload-view iframe').getByText('Provider preview fixture.').waitFor();
  assert.equal(previewRequests,1,'explicit verified iframe exactly one load');
  assert.equal(metadataRequests.length,0,'no metadata prefetch even for selected approved review');
  await page.getByRole('button',{name:'View reviewed metadata'}).click();
  await page.getByText('Fixture reviewed title',{exact:true}).waitFor();
  assert.equal(metadataRequests.length,1);
  assert.match(await page.locator('.upload-private-metadata').innerText(),/Verified private summary/);
  assert.match(await page.locator('.upload-private-metadata').innerText(),/<img src=/);
  assert.equal(await page.locator('.upload-private-metadata img').count(),0,'metadata markup must be literal text');
  assert.equal(await page.locator('.upload-view iframe').count(),1);assert.equal(previewRequests,1,'metadata refresh preserves already opened preview');
  const outputSelect=page.locator('.upload-output-select'),options=await outputSelect.locator('option').evaluateAll(xs=>xs.map(x=>({value:x.value,label:x.textContent})));
  const pendingOption=options.find(x=>x.label.includes(item.run)).value,reviewedOption=options.find(x=>x.label.includes(second.run)).value;
  await outputSelect.selectOption(pendingOption);
  assert.equal(await page.locator('.upload-private-metadata').count(),0);
  assert.equal(await page.locator('.upload-view iframe,.upload-view .upload-preview-actions a').count(),0,'selection change clears private video links');
  assert.equal(await page.getByRole('button',{name:'View reviewed metadata'}).count(),0);
  await outputSelect.selectOption(reviewedOption);
  assert.equal(metadataRequests.length,1,'switching back must not prefetch metadata');
  const oldMediaCount=mediaRequests.length;
  assert.equal(await page.locator('.upload-view iframe').count(),0);
  holdMedia=true;mediaMode='ready';await page.getByRole('button',{name:'Prepare Drive preview'}).click();
  for(let i=0;i<100&&!releaseMedia;i++)await new Promise(r=>setTimeout(r,10));assert(releaseMedia);
  await outputSelect.selectOption(pendingOption);holdMedia=false;releaseMedia();releaseMedia=null;
  await outputSelect.selectOption(reviewedOption);
  assert.equal(mediaRequests.length,oldMediaCount+1,'selection change never grants or inspects automatically');
  assert.equal(await page.locator('.upload-view iframe,.upload-view .upload-preview-actions a').count(),0,'late Drive response discarded');

  holdMeta=true;
  await page.getByRole('button',{name:'View reviewed metadata'}).click();
  await page.getByRole('button',{name:'Checking metadata…'}).waitFor();
  for(let i=0;i<100&&!releaseMeta;i++)await new Promise(r=>setTimeout(r,10));assert(releaseMeta);
  await outputSelect.selectOption(pendingOption);
  holdMeta=false;releaseMeta();releaseMeta=null;
  await outputSelect.selectOption(reviewedOption);
  assert.equal(await page.locator('.upload-private-metadata').count(),0,'late result discarded when selection changes');
  metadataMode='mismatch';
  await page.getByRole('button',{name:'View reviewed metadata'}).click();
  await page.getByText('Private metadata unavailable. Retry.',{exact:true}).waitFor();
  assert.equal(await page.locator('.upload-private-metadata').count(),0,'mismatched revision cannot display');
  metadataMode='valid';
  await page.getByRole('button',{name:'View reviewed metadata'}).click();
  await page.getByText('Fixture reviewed title',{exact:true}).waitFor();
  // Check delayed response after navigation cannot attach to another scope.
  hold=true;mode='pending';
  await page.locator('#refresh').evaluate(e=>e.click());
  await page.waitForFunction(()=>document.querySelector('.upload-view')?.textContent.includes('Checking verified outputs'));
  for(let i=0;i<100&&!release;i++)await new Promise(r=>setTimeout(r,10));
  assert(release);
  if(width<761)await page.locator('#menu').evaluate(e=>e.click());
  await page.locator('#nav-runs').evaluate(e=>e.click());
  hold=null;release();release=null;
  await page.locator('.card-runs').waitFor();
  assert.equal(await page.locator('.upload-view').count(),0);
  mode='empty';await open();await page.getByText('No verified outputs available.',{exact:true}).waitFor();
  assert.equal(await page.locator('.upload-output-select').count(),0);
  assert.equal(await page.locator('.upload-view .upload-provider button:disabled').count(),4);
  assert.equal(socialRequests,0,'disabled gate makes no OAuth request');
  socialEnabled=true;mode='reviewed';mediaMode='ready';
  await page.locator('#refresh').evaluate(e=>e.click());
  await page.getByText('Publishing accounts',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Connect TikTok'}).waitFor();
  assert.equal(socialRequests,1);
  assert.equal(await page.locator('.upload-provider').count(),0,'no duplicate manual destination cards when OAuth enabled');
  assert.equal(await page.locator('.social-oauth-card').count(),4);
  assert.equal(await page.getByRole('combobox',{name:'Upload mode for YouTube'}).count(),0);
  const previousPreviews=previewRequests;
  await page.getByRole('button',{name:'Prepare Drive preview'}).click();
  await page.frameLocator('.upload-view iframe').getByText('Provider preview fixture.').waitFor();
  const uploadMode=page.getByRole('combobox',{name:'Upload mode for YouTube'});await uploadMode.waitFor();
  assert.equal(await uploadMode.inputValue(),'','no default publish mode');
  await uploadMode.selectOption('private');assert.equal(await page.getByRole('button',{name:'Review upload'}).isEnabled(),true);
  await page.getByRole('button',{name:'View reviewed metadata'}).click();
  await page.getByText('Fixture reviewed title',{exact:true}).waitFor();
  assert.equal(previewRequests,previousPreviews+1,'OAuth integration preserves Drive iframe');
  assert.equal(socialRequests,1,'metadata changes must not request account status again');
  await page.locator('.upload-output-select').selectOption(pendingOption);
  assert.equal(await uploadMode.count(),0,'changing selected run clears direct upload control');
  await go('#nav-runs');
  assert.equal(await page.locator('.social-oauth').count(),0,'scope exit clears linked account view');
  socialEnabled=false;mode='empty';await open();
  await page.getByText('No verified outputs available.',{exact:true}).waitFor();
  assert.equal(await page.locator('.upload-provider').count(),4);
  assert.equal(socialRequests,1,'disabled return does not read account connections');
  role='read_only';owner='second@example.invalid';
  const requestCount=uploadRequests;
  await page.locator('#refresh').evaluate(e=>e.click());await page.locator('.workflow-start-row[data-workflow="video"]').waitFor();
  assert.equal(await page.locator('#nav-upload').isVisible(),false);
  await page.locator('#nav-upload').evaluate(e=>e.click());
  assert.equal(await page.locator('.upload-view').count(),0);
  assert.equal(uploadRequests,requestCount,'read-only scope must not request candidates');
  assert.equal(mutationCount,0);
  await page.close();
 }
 assert.deepEqual(errors,[]);
 console.log('PASS Portal Upload real Chromium: 1280/390/320, official local marks, selected media and metadata, explicit mocked reader grant, canonical sandboxed Drive embed, stale/denied scope, no publishing or live provider requests.');
}finally{await browser.close()}
