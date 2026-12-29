import assert from 'node:assert/strict';
import {createUptimeMonitorView} from '../worker/uptime-monitor-ui.js';
let t=Date.UTC(2026,0,1,0,0,0),identity='owner',tab='api',open=false,visible=true,online=true,requests=[],paints=0,next=null;
const stamp=()=>new Date(t).toISOString(),valid=()=>({status:'ok',observedAt:stamp(),stale:false,monitors:[
 {service:'console',status:'up',intervalSeconds:300,uptime7d:99.875,uptime30d:99.9,responseMs:15,lastIncidentAt:stamp(),lastIncidentState:'up',id:'PRIVATE-MONITOR-ID',url:'https://private.invalid/'},
 {service:'workflow',status:'down',intervalSeconds:300,uptime7d:0,uptime30d:0,responseMs:0,lastIncidentAt:stamp(),lastIncidentState:'down'},
 {service:'house',status:'pending',intervalSeconds:300,uptime7d:100,uptime30d:100,responseMs:0,lastIncidentAt:null,lastIncidentState:null}
]});
const view=createUptimeMonitorView({scope:()=>identity,eligible:()=>!!identity&&visible&&online&&(tab==='cloudflare'||tab==='api'&&open),read:signal=>{requests.push(signal);return next??Promise.resolve({status:200,body:valid()})},paint:()=>paints++,esc:x=>String(x),fmt:x=>x,monitorBadge:(tone,label)=>'<b class="'+tone+'">'+label+'</b>',now:()=>t});
await view.update();assert.equal(requests.length,0,'closed API directory does not poll');
open=true;await view.update();assert.equal(requests.length,1);
let html=view.render();for(const text of ['Console','Workflow','House','99.875%','99.9%','0%','15 ms','0 ms','Pending','Recovered','Latest incident: Down','checks every 5 minutes'])assert(html.includes(text),text);
assert(!html.includes('100%'));assert(!html.includes('PRIVATE-MONITOR-ID'));assert(!html.includes('private.invalid'));
tab='cloudflare';await view.update();assert.equal(requests.length,1,'shared cache avoids second request');
t+=299999;await view.update();assert.equal(requests.length,1);
t+=1;await view.update();assert.equal(requests.length,2,'due cache refresh');
tab='api';open=true;await view.update(true);assert.equal(requests.length,3,'explicit card refresh bypasses client cache');
tab='dashboard';t+=300000;await view.update();assert.equal(requests.length,3,'unrelated tab does not poll');
tab='api';open=false;await view.update(true);assert.equal(requests.length,3,'force does not bypass collapsed view');
open=true;visible=false;await view.update();assert.equal(requests.length,3);
visible=true;online=false;await view.update();assert.equal(requests.length,3);
online=true;let resolve;next=new Promise(r=>resolve=r);const pending=view.update();assert.equal(requests.length,4);assert.match(view.render(),/Checking service health/);
open=false;view.sync();assert(requests.at(-1).aborted);resolve({status:200,body:valid()});await pending;
next=null;open=true;await view.update();assert.equal(requests.length,5,'late aborted result not cached');
identity='read-only';await view.update();assert.equal(requests.length,6,'new access scope uses new read');
next=Promise.resolve({status:200,body:{...valid(),stale:true}});await view.update(true);assert.match(view.render(),/Last observed: Up/);
next=Promise.resolve({status:200,body:{status:'unavailable',observedAt:null,stale:true,monitors:[]}});await view.update(true);assert.match(view.render(),/Service health unavailable/);assert(!view.render().includes('99.875%'));
next=Promise.resolve({status:200,body:{...valid(),monitors:[...valid().monitors,{service:'extra',status:'up'}]}});await view.update(true);assert.match(view.render(),/Service health unavailable/);
next=null;await view.update(true);next=Promise.resolve({status:403,body:valid()});await view.update(true);assert(!view.render().includes('99.875%'),'denied response clears old data');
next=new Promise(r=>resolve=r);const late=view.update(true);const last=requests.at(-1);identity=null;view.sync();assert(last.aborted);resolve({status:200,body:valid()});await late;assert(!view.render().includes('99.875%'));await view.update(true);assert(last===requests.at(-1),'None never reads');
assert(paints>0);
console.log('PASS: UptimeRobot actual view component, shared five-minute cache, scoped visibility/online, explicit refresh, cancellation and role fences, numeric zero/pending/unknown/stale, no raw provider identifiers');
