import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createCreatorRefreshPoll} from '../worker/creator-refresh.js';
import {client as portalClient} from '../../portal/worker/page.js';
import {client as consoleClient} from '../worker/studio-client.js';
const mirrored=readFileSync(new URL('../../portal/worker/creator-refresh.js',import.meta.url),'utf8');
assert.equal(mirrored,readFileSync(new URL('../worker/creator-refresh.js',import.meta.url),'utf8'));
let t=0,scope=null,requests=[],applied=[],timers=new Map(),timerId=0,settled=0;
const snap=()=>scope?{key:scope,scope:'controller-'+scope}:null;
const read=signal=>new Promise(resolve=>requests.push({signal,resolve,at:t}));
const poll=createCreatorRefreshPoll({snapshot:snap,read,apply:(r,s)=>applied.push([r,s]),settled:()=>settled++,now:()=>t,schedule:(cb,delay)=>{timers.set(++timerId,{cb,delay});return timerId},cancel:id=>timers.delete(id)});
const microtasks=()=>Promise.resolve();
assert.equal(poll.due(),null);assert.equal(await poll.tick(),false);
scope='A';assert.equal(poll.due(),60000);t=59999;assert.equal(await poll.tick(),false);
t=60000;const first=poll.tick();await microtasks();assert.equal(requests.length,1);assert.equal(poll.due(),null);assert.equal(await poll.tick(),false);
scope='B';requests[0].resolve({status:200,data:{creator:'A'}});await first;assert.equal(applied.length,0,'Prior context response never changes new view');
assert.equal(poll.due(),120000);t=119999;assert.equal(await poll.tick(),false);
t=120000;const second=poll.tick();await microtasks();assert.equal(requests.length,2);requests[1].resolve({status:200,data:{creator:'B'}});await second;
assert.deepEqual(applied,[[{status:200,data:{creator:'B'}},'controller-B']]);assert.equal(poll.due(),180000);
t=130000;scope=null;poll.pause(true);assert.equal(poll.due(),null);t=150000;scope='B-resume';assert.equal(poll.due(),180000,'Resume cannot burst before global cadence');
t=180000;const third=poll.tick();await microtasks();assert.equal(requests.length,3);scope=null;poll.pause(true);assert(requests[2].signal.aborted);
requests[2].resolve({status:200,data:{creator:'late'}});await third;assert.equal(applied.length,1,'Hidden late reply does not reveal private data');
t=250000;scope='B-resume-2';assert.equal(poll.due(),250000,'Expired pause resumes with fresh authorized read');
const fourth=poll.tick();await microtasks();assert.equal(requests.length,4);assert.equal(timers.size,1);[...timers.values()][0].cb();await fourth;
assert(requests[3].signal.aborted);assert.deepEqual(applied.at(-1),[null,'controller-B-resume-2']);assert.equal(timers.size,0);
assert.equal(poll.due(),310000);assert.equal(settled,4);assert(requests.every((r,i)=>!i||r.at-requests[i-1].at>=60000));
// Inspect and execute the exact emitted browser adapters, not a replication.
assert.doesNotThrow(()=>new Function(portalClient));assert.doesNotThrow(()=>new Function(consoleClient));
function options(body,ctx){const start=body.indexOf('const creatorRefreshPoll=createCreatorRefreshPoll({'),end=body.indexOf('\n});',start);assert(start>=0&&end>start);return vm.runInNewContext(body.slice(start,end+4)+'\ncreatorRefreshPoll',{createCreatorRefreshPoll:x=>x,...ctx})}
let calls=[],actions=[],visible=true,allowed=true,current='scope-a',role='full',status=200;
const record=(kind,...args)=>actions.push([kind,...args]);
const fakeDesk={creatorRefreshScope:()=>current,applyCreatorRefresh:(...args)=>record('badge-only',...args),isVideo:()=>false,isTab:()=>true};
const p=options(portalClient,{portalVisible:()=>visible,approvedMode:()=>allowed,view:'pipeline',universal:fakeDesk,workspaceRefreshEpoch:12,workflowReadEpoch:3,workspaceData:{email:'fixture@example.test'},workspaceRole:()=>role,
 request:async(...args)=>{calls.push(args);return {r:{ok:status===200,status},j:{source_head:'a'.repeat(40),runs:[]}}},
 showAuth:()=>record('auth-lost'),refresh:()=>record('role-recheck'),armPortalTimer:()=>record('arm-timer')});
assert.equal(p.snapshot().scope,current);visible=false;assert.equal(p.snapshot(),null);visible=true;allowed=false;assert.equal(p.snapshot(),null);allowed=true;
const signal=new AbortController().signal,portalRead=await p.read(signal);assert.deepEqual(calls[0],['/api/pipelines',undefined,signal]);p.apply(portalRead,current);
assert.equal(actions[0][0],'badge-only');p.apply({status:503},current);assert.deepEqual(actions.at(-1),['badge-only',null,current]);
p.apply({status:401},current);assert.equal(actions.at(-1)[0],'auth-lost');p.apply({status:403},current);assert.equal(actions.at(-1)[0],'role-recheck');
assert(portalClient.includes('creatorRefreshPoll.pause(Boolean(universal.pauseCreatorRefresh?.()))'));
assert(portalClient.includes('creatorDue=typeof creatorRefreshPoll'));assert(portalClient.includes('void creatorRefreshPoll.tick()'));
const c=options(consoleClient,{canPoll:()=>visible,technicalRead:()=>allowed,universalDesk:fakeDesk,tab:'pipeline:research:dashboard',consoleRouteEpoch:1,profile:'fixture',data:{actorProfile:null},monitorRole:()=>role,
 fetch:async(...args)=>{calls.push(args);return {ok:status===200,status,json:async()=>({source_head:'a'.repeat(40),runs:[]})}},discardDashboard:()=>record('locked'),location:{pathname:'/',search:'',replace:()=>record('redirect')},clearPrivateDesk:()=>record('clear-private'),clearConsoleView:()=>record('clear-view'),refresh:()=>record('role-recheck')});
assert.equal(c.snapshot().scope,current);visible=false;assert.equal(c.snapshot(),null);visible=true;allowed=false;assert.equal(c.snapshot(),null);allowed=true;
const consoleRead=await c.read(signal);assert.equal(calls.at(-1)[0],'/api/pipelines');assert.equal(calls.at(-1)[1].method,'GET');assert.equal(calls.at(-1)[1].credentials,'same-origin');assert.equal(calls.at(-1)[1].signal,signal);c.apply(consoleRead,current);
assert.equal(actions.at(-1)[0],'badge-only');c.apply(null,current);assert.deepEqual(actions.at(-1),['badge-only',null,current]);c.apply({status:401},current);assert.equal(actions.at(-1)[0],'redirect');c.apply({status:403},current);assert.equal(actions.at(-1)[0],'role-recheck');
assert(consoleClient.includes('if(!loading)void creatorRefreshPoll.tick()'));assert(consoleClient.includes('creatorRefreshPoll.pause();creatorBadges.clear()'));
console.log('Creator automatic refresh: exact mirrored single-flight 60s visible cadence, stale/hidden/timeout fencing, both emitted adapters and auth-loss exceptions PASS.');
