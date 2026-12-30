import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import vm from 'node:vm';
import studio,{workflowRosterView} from '../worker/studio.js';
import {client} from '../worker/studio-client.js';

const raw=new DatabaseSync(':memory:');
for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
const DB={prepare(sql){const q=raw.prepare(sql),bind=(...a)=>({first:async()=>q.get(...a),all:async()=>({results:q.all(...a)}),run:async()=>({meta:q.run(...a)})});return {bind,...bind()}}};
const past=Date.now(),legacyStamp=new Date(past-20*60*60000).toISOString();
raw.prepare("INSERT INTO workspace VALUES('drive_roster',?,?)").run(JSON.stringify({count:1}),legacyStamp);
function profile(name,{active=1,registered=true,membership=true,connected=1,managed=1,age=1000,mismatch=false,email=name+'@example.test'}={}){
 const id='googledrive_'+name,label='Fixture '+name,folder='private-folder-'+name,generation='private-generation-'+name;
 raw.prepare('INSERT INTO drive_profiles(id,email,label,payload,updated,active) VALUES(?,?,?,?,?,?)').run(id,email,label,JSON.stringify({status:'ok',files:[{name:'fixture-saved-'+name}]}),legacyStamp,active);
 if(registered)raw.prepare('INSERT INTO drive_access_keys(profile,email,verifier,folder_id,key_file_id,created) VALUES(?,?,?,?,?,?)').run(id,email,'private-verifier-'+name,folder,'private-key-file-'+name,generation);
 if(membership)raw.prepare('INSERT INTO workflow_drive_membership(profile,email,folder_id,key_created,observed_at,connected,managed) VALUES(?,?,?,?,?,?,?)').run(id,email,folder,mismatch?'old-generation':generation,past-age,connected,managed);
 return id
}
const fresh=profile('fresh'),stale=profile('stale',{age:36*60000}),disconnected=profile('disconnected',{active:0,connected:0}),changed=profile('changed',{mismatch:true}),unverified=profile('unverified',{membership:false}),missingKey=profile('missing',{registered:false}),legacy=profile('legacy-unregistered',{registered:false,membership:false}),dupEmail='duplicate@example.test';
const duplicate=profile('duplicate',{email:dupEmail});profile('duplicate-other',{email:dupEmail,membership:false,registered:false});
const projected=await workflowRosterView(DB);
assert.equal(projected.source,'dedicated');assert.equal(projected.accessState,'paused');assert.equal(projected.syncedAt,null);assert.equal(projected.manualSyncAvailable,false);
const byId=Object.fromEntries(projected.accounts.map(a=>[a.id,a]));
assert.equal(byId[fresh].connectionState,'connected');assert.equal(byId[fresh].observedAt,new Date(past-1000).toISOString());assert.equal(byId[fresh].accessKeyRegistered,true);
assert.equal(byId[stale].connectionState,'stale');assert.equal(byId[disconnected].connectionState,'disconnected');assert.equal(byId[disconnected].active,false);
assert.equal(byId[changed].connectionState,'unverified');assert.equal(byId[changed].observedAt,null);assert.equal(byId[unverified].connectionState,'unverified');assert.equal(byId[unverified].observedAt,null);
assert.equal(byId[missingKey].accessKeyRegistered,false);assert.equal(byId[missingKey].connectionState,'unverified');
assert.equal(byId[duplicate].connectionState,'unverified');assert.equal(byId[duplicate].accessKeyRegistered,false);assert.equal(byId[legacy],undefined);
assert.doesNotMatch(JSON.stringify(projected),/private-(?:folder|generation|verifier|key-file)|old-generation/);
const request=new Request('https://console.pidailey.workers.dev/api/dashboard?profile='+fresh,{headers:{'oai-authenticated-user-id':'cloudflare-owner'}});
const env={DB,WORKFLOW_DRIVE_PROVIDER:{}};
const owner=await (await studio.fetch(request,env,{scope:'owner',role:'full'})).json();
assert.equal(owner.roster.accessState,'paused');assert.equal(owner.roster.syncedAt,legacyStamp);assert.deepEqual(owner.workflowRoster,projected);
const delegated=await (await studio.fetch(request,env,{scope:'drive',role:'full'})).json();assert.equal(delegated.workflowRoster,undefined);
const legacyOwner=await (await studio.fetch(request,{DB},{scope:'owner',role:'full'})).json();assert.equal(legacyOwner.workflowRoster,undefined);
// A current, exact single account remains fresh, despite old unrelated metadata.
raw.prepare('DELETE FROM workflow_drive_membership WHERE profile!=?').run(fresh);raw.prepare('DELETE FROM drive_access_keys WHERE profile!=?').run(fresh);
const current=await workflowRosterView(DB);assert.equal(current.accessState,'fresh');assert.equal(current.accounts.length,1);assert.equal(current.syncedAt,byId[fresh].observedAt);
raw.prepare('UPDATE workflow_drive_membership SET key_created=? WHERE profile=?').run('different-generation',fresh);
assert.equal((await workflowRosterView(DB)).accessState,'paused');

const tech=client.slice(client.indexOf('function monitorRole()'),client.indexOf('function monitorNativeAccess()')),users=client.slice(client.indexOf('let accountSyncBusy=false'),client.indexOf('// Owner-only saved draft and review compatibility logic'));
const calls=[],toasts=[];let reads=0;
const context=vm.createContext({data:{role:'full',roster:owner.roster,workflowRoster:projected,profiles:[{id:fresh,label:'Fresh'}],requests:[{kind:'refresh',value:'accounts',status:'pending'}],drive:{files:[{name:'fixture-selected-inventory'}]}},profile:fresh,tab:'users',accessMode:'owner',telemetryEpoch:0,canPoll:()=>true,render(){},toast:x=>toasts.push(x),refresh:async()=>{reads++},fetch:async(path,init)=>{calls.push([path,JSON.parse(init.body)]);return {ok:true,json:async()=>({ok:true,status:'ok',checked:2,considered:1,provisioned:1})}},esc:x=>String(x??''),card:(title,body)=>title+' '+body,pill:(tone,text)=>tone+' '+text,fmt:x=>String(x??''),link:()=>''});
vm.runInContext(tech+users,context);
let html=vm.runInContext('users()',context);
assert.match(html,/Refresh status/);assert.match(html,/Connected/);assert.match(html,/Verification stale/);assert.match(html,/Disconnected at last check/);assert.match(html,/Not verified/);assert.match(html,/fixture-selected-inventory/);
assert.doesNotMatch(html,/30 minutes|Drive access paused|Account sync queued|legacy-unregistered/);
await vm.runInContext('requestAccountSync()',context);assert.equal(reads,1);assert.equal(calls.length,0,'master owner cannot provision');
context.data.workflowRoster={...projected,manualSyncAvailable:true};context.data.can_sync_drive=true;context.data.can_admin_users=true;
await vm.runInContext('requestAccountSync()',context);assert.equal(calls.length,0,'master owner remains refresh-only even with inconsistent projection');
context.data.access='drive';context.data.actorProfile=fresh;context.data.actorAccessVerified=true;context.accessMode='drive';context.data.can_sync_drive=false;
assert.match(vm.runInContext('users()',context),/Refresh status/);await vm.runInContext('requestAccountSync()',context);assert.equal(calls.length,0,'Full delegated without exact server capability cannot provision');
context.data.can_sync_drive=true;
html=vm.runInContext('users()',context);assert.match(html,/Request account sync/);
await vm.runInContext('requestAccountSync()',context);assert.deepEqual(calls,[['/api/workflow-drive-sync',{confirmed:true}]]);assert.equal(reads,4);
context.profile=stale;html=vm.runInContext('users()',context);assert.doesNotMatch(html,/fixture-selected-inventory/);assert.match(html,/Select a verified connected account/);
const key=vm.runInContext('monitorRosterKey()',context);
context.data.workflowRoster={...context.data.workflowRoster,accounts:projected.accounts.map(a=>a.id===fresh?{...a,connectionState:'disconnected'}:a)};
assert.notEqual(vm.runInContext('monitorRosterKey()',context),key,'dedicated membership changes invalidate permissions');
context.data.role='read_only';await vm.runInContext('requestAccountSync()',context);assert.equal(calls.length,1);
console.log('PASS dedicated registered Drive roster: exact active unique membership, stale/disconnected/mismatch/duplicate/unknown, owner-only additive field and privacy, legacy telemetry unchanged, explicit capability-gated sync and stale permissions.');
