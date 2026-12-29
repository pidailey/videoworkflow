import assert from 'node:assert/strict';
import {createRunLifecycleDialog} from '../worker/run-lifecycle-ui.js';
import {createRunLifecycleDialog as consoleLifecycle} from '../../console/worker/run-lifecycle-ui.js';
import {readFileSync} from 'node:fs';
import {createCreatorBadges as portal,creatorBadgeCss as portalCss} from '../worker/creator-badge.js';
import {createCreatorBadges as consoleFactory,creatorBadgeCss as consoleCss} from '../../console/worker/creator-badge.js';
assert.equal(portal.toString(),consoleFactory.toString());assert.equal(portalCss,consoleCss);
const url='/api/run-creator/research/run-1/'+'a'.repeat(32)+'/avatar?v=7',scope={pipeline:'research',run:'run-1',allowed:true,slot:'list'},c={kind:'portal',username:'Test.Author',avatar_url:url,profile_revision:5};
class E{
 constructor(tag,text,cls){this.tagName=tag;this.textContent=text;this.className=cls;this.dataset={};this.attrs={};this.children=[];this.isConnected=true;this.srcSets=0;this.closed=false;this.inSummary=false;this.classList={contains:x=>cls===x}}
 append(...children){for(const x of children){x.parent=this;this.children.push(x)}}
 setAttribute(k,v){if(k==='src')this.srcSets++;this.attrs[k]=String(v)}
 getAttribute(k){return this.attrs[k]??null}
 removeAttribute(k){delete this.attrs[k]}
 closest(s){if(s==='details:not([open])')return this.closed?{}:null;if(s==='summary')return this.inSummary?{}:null;return this.hiddenParent?{}:null}
 replaceWith(x){const p=this.parent,i=p.children.indexOf(this);assert(i>=0);p.children[i]=x;x.parent=p;this.isConnected=false;x.isConnected=true}
 querySelectorAll(){return this.children.flatMap(x=>[...(x.tagName==='img'?[x]:[]),...x.querySelectorAll()])}
}
const make=(...a)=>new E(...a);
for(const factory of [portal,consoleFactory]){
 const badges=factory();
 assert.deepEqual(badges.view({creator:c},scope),{state:'verified',label:'Test.Author',avatar:url});
 assert.equal(badges.view({creator:null},scope).state,'unknown');
 assert.equal(badges.view({},scope).state,'unverified');
 assert.equal(badges.view({}, {...scope,pipeline:'video'}).state,'unknown');
 assert.equal(badges.view({creator:c},{...scope,allowed:false}).state,'unknown');
 assert.equal(badges.view({creator:c},{...scope,run:'wrong-run'}).state,'unverified');
 const nativeScope={pipeline:'video',run:'first_project',allowed:true,slot:'native'},instance='b'.repeat(32),nativeURL='/api/run-creator/video/first_project/'+instance+'/avatar?v=9',nativeCreator={kind:'portal',username:'subhajit',avatar_url:nativeURL,profile_revision:6};
 assert.deepEqual(badges.view({creator:nativeCreator},nativeScope),{state:'verified',label:'subhajit',avatar:nativeURL});
 assert.equal(badges.view({creator:nativeCreator},{...nativeScope,pipeline:'research'}).state,'unverified');
 for(const run of ['prototype','constructor','draft-abc'])assert.equal(badges.view({creator:{...nativeCreator,avatar_url:nativeURL.replace('first_project',run)}},{...nativeScope,run}).state,'unverified');
 const uppercase='A_Run_01';assert.equal(badges.view({creator:{...nativeCreator,avatar_url:nativeURL.replace('first_project',uppercase)}},{...nativeScope,run:uppercase}).state,'verified');
 const fallback={creator:nativeCreator};
 const nativeBadge=badges.badge(make,{}, {...nativeScope,fallback});
 assert.equal(nativeBadge.children[1].textContent,'Created by subhajit');
 assert.equal(nativeBadge.querySelectorAll()[0].dataset.creatorSrc,nativeURL);
 const noPhoto=badges.badge(make,{}, {...nativeScope,fallback:{creator:{...nativeCreator,avatar_url:null}}});assert.equal(noPhoto.children[1].textContent,'Created by subhajit');assert.equal(noPhoto.querySelectorAll().length,0);
 assert.equal(badges.badge(make,{}, {...nativeScope,allowed:false,fallback}).querySelectorAll().length,0);
 assert.equal(badges.badge(make,{}, {...nativeScope,fallback:{creator:{id:'b'.repeat(64),label:'Unverified label'}}}).children[1].textContent,'Created by Unknown');

 for(const avatar_url of ['https://example.invalid'+url,'//same.invalid'+url,url.replace('research','builder'),url.replace('run-1','run-2'),url.replace('a'.repeat(32),'a'.repeat(31)),url.replace('v=7','v=0'),url.replace('v=7','v=9007199254740992'),url+'&foo=1']){
  assert.equal(badges.view({creator:{...c,avatar_url}},scope).state,'unverified',avatar_url)
 }
 for(const profile_revision of [0,-1,1.5,null,Number.MAX_SAFE_INTEGER+1])assert.equal(badges.view({creator:{...c,profile_revision}},scope).state,'unverified');
 assert.equal(badges.view({creator:{...c,username:'bad<markup'}},scope).state,'unverified');
 for(const kind of ['console_master','console_drive']){
  assert.equal(badges.view({creator:{kind,username:null,avatar_url:null,profile_revision:null}},scope).state,'unknown');
  assert.equal(badges.view({creator:{...c,kind}},scope).state,'unverified');
 }
 assert.equal(badges.view({creator:{...c,username:null}},scope).avatar,url,'verified anonymous linked avatar remains available without invented name');
 const denied=badges.badge(make,{creator:c},{...scope,allowed:false});assert.equal(denied.querySelectorAll().length,0);
 const root=make('div'),first=badges.badge(make,{creator:c},scope);root.append(first);
 const image=first.querySelectorAll()[0];assert.equal(image.getAttribute('src'),null);assert.equal(image.getAttribute('loading'),'lazy');assert.equal(image.getAttribute('referrerpolicy'),'no-referrer');
 image.closed=true;badges.hydrate(root);assert.equal(image.srcSets,0,'closed menu no avatar fetch');
 image.closed=false;badges.hydrate(root);assert.equal(image.getAttribute('src'),url);assert.equal(image.srcSets,1);
 const second=badges.badge(make,{creator:c},scope);root.children=[];image.isConnected=false;root.append(second);badges.hydrate(root);
 assert.equal(second.querySelectorAll()[0],image,'same-scope repaint reuses image node');assert.equal(image.srcSets,1);
 const stale=badges.badge(make,{creator:c},scope).querySelectorAll()[0];stale.setAttribute('src',url);stale.isConnected=false;badges.error({target:stale});
 assert.equal(badges.badge(make,{creator:c},scope).querySelectorAll().length,1,'detached failure does not poison current cache');
 badges.error({target:image});assert.equal(image.getAttribute('src'),null);assert.equal(badges.badge(make,{creator:c},scope).querySelectorAll().length,0,'failed image falls back without request loop');
 badges.clear();assert.equal(badges.badge(make,{creator:c},scope).querySelectorAll().length,1,'new authorized scope restores eligibility');
 root.children=[];badges.hydrate(root);assert.equal(image.getAttribute('src'),null);
}
console.log('PASS identical creator badge modules; exact projection, cross-scope/invalid/denied rejection, safe lazy hydration, image reuse, failure fallback, privacy clearing.');

// Lifecycle fallback must match the currently reviewed pipeline/run/revision
// and current authorized scope; display metadata never grants deletion.
const ownInstance='b'.repeat(32),ownUrl='/api/run-creator/video/first_project/'+ownInstance+'/avatar?v=4',display={kind:'portal',username:'subhajit',avatar_url:ownUrl,profile_revision:7};
for(const factory of [createRunLifecycleDialog,consoleLifecycle]){
 let key='current',authorized=true,plan={available:false,source_head:'a'.repeat(40),runs:[{pipeline:'video',run:'first_project',revision:3,creation_instance:ownInstance,creator:{id:'c'.repeat(64),label:'Verified creator',creation_instance:ownInstance,...display},can_delete:false}]};
 const controller=factory({document:{},scope:()=>key,canRead:()=>authorized,canWrite:()=>false,fetch:async()=>({ok:true,json:async()=>structuredClone(plan)})});
 const sync=async()=>{controller.sync();await new Promise(resolve=>setTimeout(resolve,0))};
 await sync();assert.deepEqual(controller.creatorRecord('video','first_project',3,'a'.repeat(40)),{creator:display});assert(!controller.mayDelete('video','first_project',3));
 for(const args of [['video','first_project',4,'a'.repeat(40)],['video','first_project',undefined,'a'.repeat(40)],['research','first_project',3,'a'.repeat(40)],['video','other',3,'a'.repeat(40)],['video','first_project',3,'b'.repeat(40)],['video','first_project',3,undefined]])assert.equal(controller.creatorRecord(...args),null);
 key='new';assert.equal(controller.creatorRecord('video','first_project',3,'a'.repeat(40)),null);
 plan.runs[0].creator.avatar_url=ownUrl.replace(ownInstance,'d'.repeat(32));await sync();assert.equal(controller.creatorRecord('video','first_project',3,'a'.repeat(40)),null);
 key='raw-label';plan.runs[0].creator={id:'c'.repeat(64),label:'Verified creator'};await sync();assert.equal(controller.creatorRecord('video','first_project',3,'a'.repeat(40)),null);
 authorized=false;assert.equal(controller.creatorRecord('video','first_project',3,'a'.repeat(40)),null);
}
for(const path of ['../worker/page.js','../../console/worker/studio-client.js']){
 const source=readFileSync(new URL(path,import.meta.url),'utf8');assert(!source.includes('Creator account: '),'No duplicate creator label in rendered run cards');
}
console.log('PASS verified, revision-scope lifecycle fallback, native underscore/uppercase photo route, silhouette without current image, no forged label and no duplicate creator row.');
