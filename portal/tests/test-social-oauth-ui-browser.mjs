import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {googleSansAsset} from '../worker/google-sans.js';
import {createSocialOAuthUI,socialOAuthCss,socialOAuthCallbackPage,socialOAuthCallbackCss,socialOAuthCallbackScript} from '../worker/social-oauth-ui.js';
import {uploadProviderLogos} from '../worker/upload-ui.js';
import {providerDirectory} from '../worker/provider-directory.js';
assert.doesNotThrow(()=>new Function(socialOAuthCallbackScript));assert.doesNotThrow(()=>new Function('const createSocialOAuthUI='+createSocialOAuthUI.toString()));
assert(!/https?:\/\/|analytics|iframe/.test(socialOAuthCallbackPage));
assert(socialOAuthCallbackPage.includes('name="referrer" content="no-referrer"'));
assert(socialOAuthCallbackPage.includes('href="/"'));
const executablePath=process.env.PORTAL_SOCIAL_OAUTH_CHROMIUM;
if(!executablePath){console.log('PASS isolated social OAuth HTML/assets parse; set PORTAL_SOCIAL_OAUTH_CHROMIUM for actual browser.');process.exit(0)}
const {chromium}=createRequire(import.meta.url)('playwright'),browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const origin='https://workflow.fixture.invalid',csp="default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'";
const logos=uploadProviderLogos(providerDirectory()),digest='d'.repeat(64),jobId='b'.repeat(64),otherId='c'.repeat(64);
const output={run:'verified-output',creation_instance:'a'.repeat(32),source_head:'b'.repeat(40),revision:9,review_verified:true,final_approved:true,media_available:true},tuple={run:output.run,creation_instance:output.creation_instance,expected_head:output.source_head,expected_revision:output.revision},nextOutput={...output,run:'other-output',revision:10};
const linked={youtube:{state:'linked',label:'Verified channel',email_matched:true,upload_available:true,modes:['private','unlisted','public']},tiktok:{state:'linked',label:'Creator named TikTok',email_matched:false,upload_available:true,modes:['draft','public']},instagram:{state:'unlinked'},facebook:{state:'unavailable'}};
const disclosures=[{id:'made_for_kids',label:'Made for kids?',required:true},{id:'altered_synthetic',label:'Altered or synthetic content?',required:true}],answers={made_for_kids:false,altered_synthetic:true};
const widgetPage='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/widget.css"><script src="/widget.js" defer></script></head><body><main id="widget"></main></body></html>';
const widgetJs='const createSocialOAuthUI='+createSocialOAuthUI.toString()+';const logos='+JSON.stringify(logos)+';let actor="fixture-a",selection=null,active=true;window.navigations=[];const ui=createSocialOAuthUI({document,logos,identity:()=>actor,active:()=>active,canRead:()=>active,selection:()=>selection,navigate:u=>window.navigations.push(u),authLost:()=>{active=false;ui.reset()}});window.setSelection=s=>{selection=s;ui.mount(document.getElementById("widget"))};window.switchActor=a=>{actor=a;ui.mount(document.getElementById("widget"))};ui.mount(document.getElementById("widget"));';
const widgetCss=socialOAuthCss+'body{margin:0;padding:12px;background:#000;color:#eee;font-family:system-ui,sans-serif}main{min-width:0}button{font:inherit;cursor:pointer}button:disabled{cursor:not-allowed}*{box-sizing:border-box}';
const errors=[];let tests=0;
try{
 for(const width of [1280,390,320]){
  let statusMode='linked',reviewMode='valid',confirmMode='valid',jobPhase='reserved',holdReview=false,releaseReview=null,linkMode='bad',callbackMode='choices',callbackRequests=0,reviewRequests=[],confirmRequests=[],statusRequests=[],linkRequests=[],publishStatusRequests=[],continueRequests=[],continueMode='valid';
  const page=await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce',isMobile:width<761,hasTouch:width<761});
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),path=url.pathname,fill=(value,status=200,type='application/json')=>route.fulfill({status,contentType:type+';charset=utf-8',headers:{'content-security-policy':csp,'referrer-policy':'no-referrer'},body:typeof value==='string'?value:JSON.stringify(value)});
   if(url.origin!==origin){errors.push('unexpected external navigation');return route.abort()}
   const expiry=Math.floor(Date.now()/1000)+300;
   if(path.startsWith('/fonts/')){const asset=googleSansAsset(new Request(url));if(asset)return route.fulfill({status:200,contentType:'font/woff2',body:Buffer.from(await asset.arrayBuffer())})}
   if(path==='/widget')return fill(widgetPage,200,'text/html');
   if(path==='/widget.js')return fill(widgetJs,200,'application/javascript');
   if(path==='/widget.css')return fill(widgetCss,200,'text/css');
   if(path==='/api/social-link/callback')return fill(socialOAuthCallbackPage,200,'text/html');
   if(path==='/social-link-callback.js')return fill(socialOAuthCallbackScript,200,'application/javascript');
   if(path==='/social-link-callback.css')return fill(socialOAuthCallbackCss,200,'text/css');
   if(path==='/api/social-link/status'){
    assert.equal(req.method(),'GET');statusRequests.push(path);
    if(statusMode==='no-capability')return fill({available:true,providers:{...linked,youtube:{...linked.youtube,upload_available:false}}});
    if(statusMode==='copy-ready')return fill({available:true,providers:{...linked,youtube:{...linked.youtube,upload_available:false},tiktok:{...linked.tiktok,modes:['draft']},facebook:{state:'linked',label:'Facebook Page',email_matched:true,upload_available:true,modes:['draft']}}});
    if(statusMode==='disclosure'||statusMode==='bad-disclosure')return fill({available:true,providers:{...linked,youtube:{...linked.youtube,disclosures:statusMode==='disclosure'?disclosures:[...disclosures,disclosures[0]]}}});
    return fill({available:true,providers:linked})
   }
   if(path==='/api/social-link/start'){
    linkRequests.push(req.postDataJSON());assert.deepEqual(req.postDataJSON(),{platform:'instagram',confirmed:true});
    return fill({redirect_url:linkMode==='bad'?'https://connect.composio.dev.evil.invalid/link/ln_fixture123':'https://connect.composio.dev/link/ln_fixture123',expires_at:expiry})
   }
   if(path==='/api/social-link/complete'){
    callbackRequests++;assert.equal(req.method(),'POST');assert.deepEqual(req.postDataJSON(),{session_uri:'opaque-session-uri-1234'});
    assert.equal(new URL(page.url()).search,'','callback query scrubbed before completion call');assert.equal(new URL(page.url()).hash,'');assert(!req.headers()['referer']?.includes('session_uri'));
    if(callbackMode==='denied')return fill({},403);
    if(callbackMode==='direct')return fill({platform:'tiktok',state:'review',target:'tiktok-creator',label:'<img src="https://evil.invalid">',digest,email_matched:false});
    return fill({platform:'facebook',state:'review',choices:[{id:'101',label:'Page one'},{id:'102',label:'Page two'}]})
   }
   if(path==='/api/social-link/review'){
    assert.deepEqual(req.postDataJSON(),{target:'102'});
    return fill({platform:'facebook',state:'review',target:'102',label:'Page two',digest,email_matched:true})
   }
   if(path==='/api/social-link/confirm'){
    assert.deepEqual(req.postDataJSON(),{target:'102',digest,confirmed:true});
    return fill({platform:'facebook',state:'linked',label:'Page two',email_matched:true})
   }
   if(path==='/api/social-upload/review'){
    const b=req.postDataJSON();reviewRequests.push(b);
    if(statusMode==='copy-ready'){
     assert(['tiktok','facebook'].includes(b.platform));assert.deepEqual(b,{platform:b.platform,...tuple,mode:'draft'});
     return fill({available:true,review:{platform:b.platform,run:output.run,mode:'draft',target_label:b.platform==='tiktok'?'Creator named TikTok':'Facebook Page',title:'Copy fixture title',description:'Copy fixture description',tags:['test'],digest,size:4096,expires:expiry}})
    }
    assert.deepEqual(b,{platform:'youtube',...tuple,mode:'private',...(statusMode==='disclosure'?{disclosures:answers}:{})});
    const mode=reviewMode;if(holdReview)await new Promise(r=>{releaseReview=r});
    try{return await fill(mode==='unavailable'?{available:false}:{available:true,review:{platform:'youtube',run:output.run,mode:'private',target_label:mode==='mismatch'?'Wrong channel':'Verified channel',title:'Reviewed upload title',description:'Literal <img src="https://evil.invalid"> text',tags:['video','test'],digest,size:4096,expires:expiry,...(statusMode==='disclosure'?{disclosures:mode==='disclosure-mismatch'?{...answers,made_for_kids:true}:answers,...(mode==='category-missing'?{}:{category_label:'Education'})}:{})}})}catch{return}
   }
   if(path==='/api/social-upload/confirm'){
    const b=req.postDataJSON();confirmRequests.push(b);assert.deepEqual(b,{platform:'youtube',...tuple,mode:'private',confirmed:true,digest,...(statusMode==='disclosure'?{disclosures:answers}:{})});
    if(confirmMode==='uncertain')return fill({},503);
    return fill({job_id:jobId,phase:'reserved',size:4096,offset:0,updated:Math.floor(Date.now()/1000),attention:false})
   }
   if(path==='/api/social-upload/continue'){
    continueRequests.push(req.postDataJSON());assert.deepEqual(req.postDataJSON(),{job_id:jobId});
    if(continueMode==='unavailable')return fill({},503);
    return fill({job_id:jobPhase==='mismatch'?otherId:jobId,phase:jobPhase==='mismatch'?'published':jobPhase,size:4096,offset:['processing','published','uncertain'].includes(jobPhase)?4096:0,updated:Math.floor(Date.now()/1000),attention:jobPhase==='uncertain'})
   }
   if(path==='/api/social-upload/status'){
    publishStatusRequests.push(req.postDataJSON());assert.deepEqual(req.postDataJSON(),{job_id:jobId});
    return fill({job_id:jobPhase==='mismatch'?otherId:jobId,phase:jobPhase==='mismatch'?'published':jobPhase,size:4096,offset:['processing','published','uncertain'].includes(jobPhase)?4096:0,updated:Math.floor(Date.now()/1000),attention:jobPhase==='uncertain'})
   }
   errors.push('unexpected fixture request '+path);return fill({},404)
  });
  await page.goto(origin+'/widget');await page.getByText('Verified channel',{exact:true}).waitFor();
  assert.equal(await page.locator('.social-oauth-card img').count(),4);
  assert.equal(await page.locator('.social-oauth-card img').evaluateAll(xs=>xs.every(x=>x.complete&&x.naturalWidth>0)),true);
  assert.equal(await page.getByText('Securely linked to your verified Pidailey user',{exact:true}).count(),1);
  assert.equal(await page.locator('select').count(),0,'no output selected, no upload controls');
  await page.getByRole('button',{name:'Connect Instagram'}).click();
  assert.equal(linkRequests.length,0,'start confirmation mandatory');
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByText('The secure connection page is unavailable. Try again.',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.navigations.length),0);
  linkMode='valid';await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByText('Opening the secure connection page…',{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.navigations),['https://connect.composio.dev/link/ln_fixture123']);
  assert.equal(linkRequests.length,2);
  // Fresh mount, canonical reviewed selected output. No default visibility.
  await page.reload();await page.getByText('Verified channel',{exact:true}).waitFor();
  await page.evaluate(o=>window.setSelection(o),output);
  const privacy=page.getByRole('combobox',{name:'Upload mode for YouTube'});await privacy.waitFor();
  assert.equal(await privacy.inputValue(),'');assert.equal(await page.getByRole('button',{name:'Review upload',exact:true}).isEnabled(),false);
  assert.equal(await page.getByRole('combobox',{name:'Upload mode for TikTok'}).count(),0,'unsupported modes never shown');
  assert.equal(reviewRequests.length,0);
  await privacy.selectOption('private');await page.getByRole('button',{name:'Review upload',exact:true}).click();
  await page.getByText('Reviewed upload title',{exact:true}).waitFor();
  assert.equal(await page.locator('.social-publish-review img').count(),0,'metadata text cannot create markup');
  assert.equal(confirmRequests.length,0);
  const geometry=await page.evaluate(()=>{const a=document.getElementById('widget'),rect=a.getBoundingClientRect(),nodes=[...a.querySelectorAll('*')].filter(x=>x.getClientRects().length);return {scroll:document.documentElement.scrollWidth,outside:nodes.filter(x=>{const b=x.getBoundingClientRect();return b.width>0&&(b.left<rect.left-1||b.right>rect.right+1)}).map(x=>x.className),overflow:nodes.filter(x=>x.clientWidth>4&&x.scrollWidth>x.clientWidth+2&&!['img','select','option'].includes(x.localName)).map(x=>x.className)}});
  assert(geometry.scroll<=width+1,JSON.stringify(geometry));assert.deepEqual(geometry.outside,[]);assert.deepEqual(geometry.overflow,[]);
  await page.locator('.social-publish-review').getByRole('button',{name:'Cancel'}).click();
  assert.equal(confirmRequests.length,0);
  // A mismatched exact target cannot be confirmed.
  reviewMode='mismatch';await page.getByRole('button',{name:'Review upload',exact:true}).click();await page.getByText('Direct upload is not available for this verified output and account. Manual download is still available.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Confirm upload'}).count(),0);
  // Delayed review response must not survive selected-run departure.
  reviewMode='valid';holdReview=true;await page.getByRole('button',{name:'Review upload',exact:true}).click();
  for(let i=0;i<100&&!releaseReview;i++)await new Promise(r=>setTimeout(r,10));assert(releaseReview);
  await page.evaluate(o=>window.setSelection(o),nextOutput);holdReview=false;releaseReview();releaseReview=null;
  await page.evaluate(o=>window.setSelection(o),output);
  assert.equal(await page.getByRole('button',{name:'Confirm upload'}).count(),0);
  await privacy.selectOption('private');await page.getByRole('button',{name:'Review upload',exact:true}).click();
  await page.getByText('Reviewed upload title',{exact:true}).waitFor();
  confirmMode='uncertain';await page.getByRole('button',{name:'Confirm upload'}).click();
  await page.getByText('Upload request was not confirmed. Review the existing server record before submitting again.',{exact:true}).waitFor();
  assert.equal(confirmRequests.length,1);assert.equal(await page.getByText('Publication verified',{exact:true}).count(),0);
  // Explicit new review, no automatic retry; actual server journal then status.
  confirmMode='valid';await page.getByRole('button',{name:'Review existing upload',exact:true}).click();
  await page.getByText('Reviewed upload title',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Confirm upload'}).click();
  await page.getByText('Reserved · waiting to start',{exact:true}).waitFor();
  assert.equal(confirmRequests.length,2);assert.equal(publishStatusRequests.length,0,'no status polling');
  assert.equal(continueRequests.length,0,'no automatic continuation');
  continueMode='unavailable';await page.getByRole('button',{name:'Continue upload'}).click();
  await page.getByText('Provider outcome could not be verified. Refresh the current upload status before continuing.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Continue upload'}).count(),0);assert.equal(await page.getByRole('button',{name:'Check provider status'}).count(),0,'local ambiguity demands read-only journal refresh');
  await page.getByRole('button',{name:'Refresh upload status'}).click();await page.getByText('Reserved · waiting to start',{exact:true}).waitFor();
  continueMode='valid';jobPhase='processing';await page.getByRole('button',{name:'Continue upload'}).click();
  await page.getByText('Provider processing',{exact:true}).waitFor();
  assert.equal(continueRequests.length,2);assert.equal(publishStatusRequests.length,1);
  assert.equal(await page.getByRole('button',{name:'Continue upload'}).count(),0);
  jobPhase='uncertain';await page.getByRole('button',{name:'Check provider status'}).click();await page.getByText('Outcome unconfirmed · check status',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Continue upload'}).count(),0);
  jobPhase='processing';await page.getByRole('button',{name:'Check provider status'}).click();await page.getByText('Provider processing',{exact:true}).waitFor();assert.equal(continueRequests.length,4);
  jobPhase='mismatch';await page.getByRole('button',{name:'Refresh upload status'}).click();
  await page.getByText('Upload status could not be verified. Refresh status before taking further action.',{exact:true}).waitFor();
  assert.equal(await page.getByText('Provider processing',{exact:true}).count(),1,'do not paint wrong job receipt');
  jobPhase='published';await page.getByRole('button',{name:'Refresh upload status'}).click();
  await page.getByText('Upload verified · Private',{exact:true}).waitFor();
  statusMode='no-capability';await page.reload();await page.getByText('Verified channel',{exact:true}).waitFor();await page.evaluate(o=>window.setSelection(o),output);
  assert.equal(await page.getByRole('combobox',{name:'Upload mode for YouTube'}).count(),0,'inactive provider capability leaves manual path untouched');
  statusMode='bad-disclosure';await page.reload();await page.getByText('Verified channel',{exact:true}).waitFor();await page.evaluate(o=>window.setSelection(o),output);
  assert.equal(await privacy.count(),0,'duplicate/invalid server disclosures must fail closed');
  statusMode='disclosure';reviewMode='valid';await page.reload();await page.getByText('Verified channel',{exact:true}).waitFor();await page.evaluate(o=>window.setSelection(o),output);
  const kids=page.getByRole('combobox',{name:'Made for kids? · YouTube'}),synthetic=page.getByRole('combobox',{name:'Altered or synthetic content? · YouTube'}),reviewBtn=page.getByRole('button',{name:'Review upload',exact:true});
  assert.equal(await kids.inputValue(),'');assert.equal(await synthetic.inputValue(),'');
  await privacy.selectOption('private');assert.equal(await reviewBtn.isEnabled(),false);
  await kids.selectOption('false');assert.equal(await reviewBtn.isEnabled(),false);
  await synthetic.selectOption('true');assert.equal(await reviewBtn.isEnabled(),true);
  await page.evaluate(o=>window.setSelection(o),nextOutput);await page.evaluate(o=>window.setSelection(o),output);
  assert.equal(await kids.inputValue(),'');assert.equal(await synthetic.inputValue(),'');
  await privacy.selectOption('private');await kids.selectOption('false');await synthetic.selectOption('true');
  reviewMode='disclosure-mismatch';await reviewBtn.click();await page.getByText('Direct upload is not available for this verified output and account. Manual download is still available.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Confirm upload'}).count(),0,'changed disclosure echo must block confirmation');
  reviewMode='category-missing';await reviewBtn.click();await page.getByText('Direct upload is not available for this verified output and account. Manual download is still available.',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Confirm upload'}).count(),0);
  reviewMode='valid';await reviewBtn.click();await page.getByText('Reviewed upload title',{exact:true}).waitFor();
  const reviewRows=page.locator('.social-publish-review dl>div');assert.equal(await reviewRows.filter({hasText:'Category'}).locator('dd').innerText(),'Education');assert.equal(await reviewRows.filter({hasText:'Made for kids?'}).locator('dd').innerText(),'No');assert.equal(await reviewRows.filter({hasText:'Altered or synthetic content?'}).locator('dd').innerText(),'Yes');
  await page.getByRole('button',{name:'Confirm upload'}).click();await page.getByText('Reserved · waiting to start',{exact:true}).waitFor();
  statusMode='copy-ready';await page.reload();await page.getByText('Facebook Page',{exact:true}).waitFor();await page.evaluate(o=>window.setSelection(o),output);
  const tiktokCard=page.locator('.social-oauth-card').filter({has:page.getByRole('heading',{name:'TikTok',exact:true})});
  await tiktokCard.getByRole('combobox').selectOption('draft');await tiktokCard.getByRole('button',{name:'Review upload'}).click();
  await page.getByText('Only the video is sent to TikTok drafts/inbox.',{exact:false}).waitFor();
  assert.equal(await page.getByText('Title · copy-ready',{exact:true}).count(),1);assert.equal(await page.getByText('Description · copy-ready',{exact:true}).count(),1);
  await page.locator('.social-publish-review').getByRole('button',{name:'Cancel'}).click();
  const metaCard=page.locator('.social-oauth-card').filter({has:page.getByRole('heading',{name:'Facebook',exact:true})});
  await metaCard.getByRole('combobox').selectOption('draft');await metaCard.getByRole('button',{name:'Review upload'}).click();
  await page.getByText('Tags below are copy-ready, not sent as separate platform tag fields.',{exact:true}).waitFor();
  assert.equal(await page.getByText('Tags · copy-ready',{exact:true}).count(),1);
  await page.locator('.social-publish-review').getByRole('button',{name:'Cancel'}).click();
  // Neutral callback has no external assets and never confirms automatically.
  await page.goto(origin+'/api/social-link/callback?session_uri=opaque-session-uri-1234#discard');
  await page.getByRole('combobox',{name:'Select Facebook account'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Review account'}).isEnabled(),false);
  assert.equal(new URL(page.url()).search,'');assert.equal(new URL(page.url()).hash,'');
  assert.equal(await page.getByText('opaque-session-uri-1234').count(),0);
  await page.getByRole('combobox',{name:'Select Facebook account'}).selectOption('102');
  await page.getByRole('button',{name:'Review account'}).click();
  await page.getByRole('button',{name:'Confirm Facebook account'}).waitFor();
  assert.equal(await page.getByText(digest,{exact:true}).count(),0);
  await page.getByRole('button',{name:'Confirm Facebook account'}).click();
  await page.getByText('Facebook linked',{exact:true}).waitFor();
  assert.equal(await page.getByText('No video has been uploaded.',{exact:true}).count(),1);
  assert.equal(await page.getByRole('link',{name:'Return to Workflow'}).getAttribute('href'),'/');
  callbackMode='direct';
  await page.goto(origin+'/api/social-link/callback?session_uri=opaque-session-uri-1234');
  await page.getByRole('button',{name:'Confirm TikTok account'}).waitFor();
  assert.equal(await page.locator('.social-oauth-review img').count(),0,'provider label is inert text');
  assert.equal(await page.getByText('Securely linked to your verified Pidailey user',{exact:true}).count(),1);
  const n=callbackRequests;
  await page.goto(origin+'/api/social-link/callback?session_uri=opaque-session-uri-1234&session_uri=duplicate');
  await page.getByText('This connection could not be resumed. Return to Workflow and begin again.',{exact:true}).waitFor();
  assert.equal(callbackRequests,n);assert.equal(new URL(page.url()).search,'');
  callbackMode='denied';await page.goto(origin+'/api/social-link/callback?session_uri=opaque-session-uri-1234');
  await page.getByText('Sign in to Workflow with your verified account and start again.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:/Confirm/}).count(),0);
  tests++;await page.close();
 }
 assert.deepEqual(errors,[]);
 console.log('PASS social OAuth / upload review actual Chromium '+tests+' viewports: isolated secure callback, explicit account selection, exact start/review/confirm/status, unsupported modes and stale selection denied, no provider posts or live OAuth.');
}finally{await browser.close()}
