import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createScopedPollScheduler,visiblePollPanel} from '../worker/scoped-poll.js';
const scopes=(scope,task,eligible=true,interval=3000)=>({scope,task,eligible,interval,backoff:30000});

test('Console and Portal use identical flat-worker helper source, safe to serialize as browser code',()=>{
 const consoleFile=readFileSync(new URL('../worker/scoped-poll.js',import.meta.url),'utf8');
 const portalFile=readFileSync(new URL('../../portal/worker/scoped-poll.js',import.meta.url),'utf8');
 assert.equal(consoleFile,portalFile);
 const serialized=vm.runInNewContext('('+createScopedPollScheduler.toString()+')');
 assert.equal(typeof serialized().run,'function');
 assert.equal(typeof vm.runInNewContext('('+visiblePollPanel.toString()+')'),'function');
});

test('only visible lanes read on 30s normal or 3s assignment cadence; no read when hidden/offline',async()=>{
 let now=10000,reads=[];const scheduler=createScopedPollScheduler({now:()=>now});
 const normal=()=>scheduler.run('dashboard',scopes('actor/run',()=>reads.push('dashboard'),true,30000));
 const assignment=(visible)=>scheduler.run('assignment',scopes('actor/run',()=>reads.push('assignment'),visible));
 await normal();await assignment(false);assert.deepEqual(reads,['dashboard']);
 await assignment(true);assert.deepEqual(reads,['dashboard','assignment']);
 now+=2999;await normal();await assignment(true);assert.equal(reads.length,2);
 now++;await assignment(true);assert.equal(reads.length,3);
 now+=27000;await assignment(false);await normal();assert.deepEqual(reads,['dashboard','assignment','assignment','dashboard']);
});

test('slow in-flight requests never stack, late old scope cannot delay a new account/run',async()=>{
 let now=100,resolve,read=0;const scheduler=createScopedPollScheduler({now:()=>now});
 const old=scheduler.run('assignment',scopes('A',({isCurrent})=>{read++;return new Promise(r=>{resolve=()=>{assert.equal(isCurrent(),false);r(true)}})}));
 now+=30000;assert.equal((await scheduler.run('assignment',scopes('A',()=>read++))).status,'busy');
 assert.equal((await scheduler.run('assignment',scopes('B',()=>read++))).status,'busy');
 resolve();assert.equal((await old).status,'stale');
 assert.equal((await scheduler.run('assignment',scopes('B',()=>read++))).status,'ok');assert.equal(read,2);
 now+=2999;assert.equal((await scheduler.run('assignment',scopes('B',()=>read++))).status,'waiting');
 now++;assert.equal((await scheduler.run('assignment',scopes('B',()=>read++))).status,'ok');assert.equal(read,3);
});

test('a failed read backs off, a scoped mutation response resets only that lane; explicit force still single-flight',async()=>{
 let now=0,reads=[];const scheduler=createScopedPollScheduler({now:()=>now});
 assert.equal((await scheduler.run('assignment',scopes('run',()=>{throw Error('failed')}))).status,'error');
 now=29999;assert.equal((await scheduler.run('assignment',scopes('run',()=>reads.push('plan')))).status,'waiting');
 now=30000;assert.equal((await scheduler.run('assignment',scopes('run',()=>reads.push('plan')))).status,'ok');
 now=32000;assert.equal(scheduler.mark('assignment',{scope:'run',interval:3000}),true);assert.deepEqual(reads,['plan']);
 now=33000;assert.equal((await scheduler.run('assignment',scopes('run',()=>reads.push('plan')))).status,'waiting');
 assert.equal((await scheduler.run('dashboard',{...scopes('actor',()=>reads.push('dashboard')),interval:30000})).status,'ok');
 assert.deepEqual(reads,['plan','dashboard']);
 now=35000;assert.equal((await scheduler.run('assignment',scopes('run',()=>reads.push('plan')))).status,'ok');
 assert.deepEqual(reads,['plan','dashboard','plan']);
 assert.equal((await scheduler.run('assignment',{...scopes('run',()=>reads.push('forced'),false),force:true})).status,'paused');
});

test('unseen/hidden/offline panels never qualify; viewport intersection is required when geometry is available',()=>{
 const doc={visibilityState:'visible',documentElement:{clientWidth:400,clientHeight:800}};
 const win={navigator:{onLine:true},innerWidth:400,innerHeight:800,getComputedStyle:()=>({display:'block',visibility:'visible'})};
 let box={left:0,right:200,top:0,bottom:300};const panel={hidden:false,closest:()=>null,getClientRects:()=>[1],getBoundingClientRect:()=>box};
 assert.ok(visiblePollPanel(panel,doc,win));
 box={left:0,right:200,top:801,bottom:900};assert.equal(visiblePollPanel(panel,doc,win),false);
 box={left:0,right:200,top:0,bottom:300};doc.visibilityState='hidden';assert.equal(visiblePollPanel(panel,doc,win),false);
 doc.visibilityState='visible';win.navigator.onLine=false;assert.equal(visiblePollPanel(panel,doc,win),false);
 win.navigator.onLine=true;panel.hidden=true;assert.equal(visiblePollPanel(panel,doc,win),false);
 panel.hidden=false;panel.closest=()=>({hidden:true});assert.equal(visiblePollPanel(panel,doc,win),false);
});

test('many run/profile switches do not create new lanes; lane count is bounded',async()=>{
 const scheduler=createScopedPollScheduler({limit:2,now:()=>0});
 for(let i=0;i<100;i++)assert.equal((await scheduler.run('assignment',scopes(String(i),()=>true))).status,'ok');
 await scheduler.run('dashboard',scopes('account',()=>true));
 assert.equal((await scheduler.run('third',scopes('account',()=>true))).status,'unavailable');
});


test('a confirmed mutation exits an older read failure backoff without triggering another request',async()=>{
 let now=0,count=0;const scheduler=createScopedPollScheduler({now:()=>now});
 await scheduler.run('assignment',scopes('run',()=>false));
 now=1000;scheduler.mark('assignment',{scope:'run',interval:3000});
 assert.equal(count,0);
 now=3999;assert.equal((await scheduler.run('assignment',scopes('run',()=>++count))).status,'waiting');
 now=4000;assert.equal((await scheduler.run('assignment',scopes('run',()=>++count))).status,'ok');assert.equal(count,1);
});
