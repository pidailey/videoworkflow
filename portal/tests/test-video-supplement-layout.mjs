import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {draftHandoffPresentation} from '../worker/draft-handoff-ui.js';
import {draftHandoffPresentation as consoleDraft} from '../../console/worker/draft-handoff-ui.js';
import {universalPortal} from '../worker/universal-portal.js';
import {createCreatorBadges} from '../worker/creator-badge.js';
import {pipelineNavigation,pipelineLabels,pipelineIcons} from '../worker/pipeline-navigation.js';
class E{
 constructor(tag,text='',cls=''){this.tagName=tag;this.textContent=text;this.className=cls;this.children=[];this.attrs={};this.dataset={};this.classList={toggle(){}}}
 append(...nodes){this.children.push(...nodes)}replaceChildren(...nodes){this.children=nodes}setAttribute(k,v){this.attrs[k]=v}removeAttribute(k){delete this.attrs[k]}
}
const ids=Object.fromEntries(['universal-folders','workflow-select-options','workflow-select-toggle','video-pipeline-extra','video-pipeline-folder','workflow-nav-label','workflow-select-panel'].map(id=>[id,new E('div')]));
globalThis.document={getElementById:id=>ids[id]};
const findAll=(node,p)=>[...(p(node)?[node]:[]),...node.children.flatMap(c=>findAll(c,p))],byClass=(node,name)=>findAll(node,x=>x.className.split(' ').includes(name));
const area=new E('main'),badges=createCreatorBadges(),make=(...a)=>new E(...a);
const long='long-run-name-'+('a'.repeat(70));
const first={name:long,format:'short',version:7,revision:4,draft_handoff:'registered',steps:[{id:'01-reference',state:'done',agent:'ChatGPT',deps:[]},{id:'02-voiceover',state:'pending',agent:'Gemini',deps:['01-reference']}]};
const second={name:'second-video',format:'clip',version:9,revision:7,creator:{kind:'portal',username:'real_owner',avatar_url:null,profile_revision:1},steps:[{id:'01-autoclip',state:'claimed',agent:'Muse',deps:[]},{id:'02-upload',state:'pending',agent:'Claude',deps:['01-autoclip']}]};
const fallback={creator:{kind:'portal',username:'verified_fallback',avatar_url:null,profile_revision:2}};
let running=false,access='full',controller,calls=0,records=[];
const render=()=>{area.replaceChildren();controller.render(area)};
controller=universalPortal({draftHandoff:draftHandoffPresentation,navigation:pipelineNavigation,pipelineLabels,pipelineIcons,make,creatorBadge:(record,pipeline,run,slot,revision)=>{
 records.push({pipeline,run,slot,revision});return badges.badge(make,record,{pipeline,run,slot,allowed:access!=='none',fallback:revision===4&&run===long?fallback:null})
},role:()=>access,identity:()=>access,active:()=>running,open:()=>{running=true;controller.syncNav('');render()},openVideo:()=>{running=false;controller.syncNav('')},videoRuns:()=>[first,second],paint:render,authLost:()=>{},request:async()=>{calls++;throw Error('unexpected network request')}});
controller.syncNav('');ids['workflow-select-options'].children.find(x=>x.dataset.workflow==='video').onclick();
const links=ids['video-pipeline-extra'].children;
for(const link of links){
 records=[];link.onclick();
 assert.equal(byClass(area,'video-supplement').length,1);
 assert.equal(byClass(area,'universal-panel-bar').length,1);
 assert.equal(byClass(area,'universal-body').length,1);
 const picker=byClass(area,'video-run-selector')[0];assert(picker&&!picker.open,'in-flow disclosure starts collapsed');
 assert.equal(byClass(area,'creator-badge').length,1,'selected run creator occurs once');
 assert.equal(findAll(area,x=>x.textContent==='Created by verified_fallback').length,1);
 assert.deepEqual(records,[{pipeline:'video',run:long,slot:'portal-video-current',revision:4}]);
 const buttons=findAll(picker,x=>x.tagName==='button');assert.equal(buttons.length,2);assert.equal(buttons[0].attrs['aria-pressed'],'true');
}
links.find(x=>x.dataset.pipelineTab==='handoffs').onclick();assert.equal(byClass(area,'video-handoff').length,1);
const path=byClass(area,'video-handoff-path')[0];assert.deepEqual(path.children.map(c=>c.textContent),['Reference / Intake','→','Voiceover']);assert.equal(byClass(area,'video-handoff-status')[0].dataset.complete,'true');
assert(findAll(area,x=>x.textContent==='Private draft receipt registered · physical access not verified').length===1);
for(const mode of ['missing',undefined]){first.draft_handoff=mode;render();const status=byClass(area,'video-handoff-status')[0];assert.equal(status.dataset.complete,'false');assert.match(status.textContent,/Private draft package (not registered|unverified)/);assert(!findAll(area,x=>x.textContent==='Upstream complete').length)}
first.draft_handoff='registered';render();assert.equal(byClass(area,'video-handoff-status')[0].dataset.complete,'true');
assert.equal(consoleDraft.toString(),draftHandoffPresentation.toString());
const longTopic={version:8,format:'video',route:'topic',draft_handoff:'missing',steps:[{id:'01-research',state:'done'},{id:'02-storyboard',state:'done'},{id:'03-voiceover',state:'pending'},{id:'04-assembly',state:'pending'}]};
assert.deepEqual(draftHandoffPresentation(longTopic),{blocked:true,message:'Private draft package not registered',pending:['03-voiceover','04-assembly']});
assert.equal(draftHandoffPresentation({...longTopic,draft_handoff:'not_required'}),null);assert.equal(draftHandoffPresentation({...longTopic,version:9,format:'clip'}),null);assert.equal(draftHandoffPresentation({...longTopic,steps:longTopic.steps.map(s=>({...s,state:'done'}))}),null);

findAll(area,x=>x.tagName==='button'&&x.textContent==='second-video')[0].onclick();
assert.equal(byClass(area,'creator-badge').length,1);assert.equal(findAll(area,x=>x.textContent==='Created by real_owner').length,1);
assert.equal(byClass(area,'video-handoff-status')[0].dataset.complete,'false');assert.equal(calls,0);
access='none';controller.syncNav('');render();assert.equal(area.children.length,0);
// Static viewport contract: no fixed-width columns are introduced; narrow
// spacing, minmax tracks, wrapping, 44px targets and reduced-motion hooks.
const style=readFileSync(new URL('../worker/page.js',import.meta.url),'utf8');
 assert.match(style,/\.video-supplement \.video-run-selector\{min-width:0;max-width:100%/);
 assert.match(style,/\.video-supplement \.video-run-options>\.btn\{min-height:44px;width:100%;min-width:0;max-width:100%;text-align:left;white-space:normal;overflow-wrap:anywhere/);
 assert.match(style,/\.video-supplement \.video-handoff-path\{display:grid;grid-template-columns:minmax\(0,1fr\) auto minmax\(0,1fr\)/);
 assert.match(style,/@media\(max-width:420px\)\{\.video-supplement \.universal-panel-bar\{padding:12px\}\.video-supplement \.universal-body\{padding:12px;gap:12px\}/);
assert.match(style,/@media\(prefers-reduced-motion:reduce\)\{\.video-supplement \*\{scroll-behavior:auto;transition:none\}\}/);
console.log('PASS native Video supplements: single verified creator, current revision, in-flow run selector, real dependency status/no requests, denied scope and static 320/390/1280px layout contracts.');
