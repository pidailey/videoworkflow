import assert from 'node:assert/strict';
import {test} from 'node:test';
import {projectProviderObservations,PROVIDER_OBSERVATIONS_ROW,PROVIDER_OBSERVATIONS_MAX_AGE} from '../worker/provider-observations.js';
const at='2026-01-01T12:00:00Z',now=Date.parse(at),soon='2026-01-01T12:01:00Z',later='2026-01-01T12:25:00Z';
const fixture=()=>({
 schema:1,observedAt:at,
 github:{source:'github_oauth_rate_limit',period:'current_rate_limit_window',observedAt:at,buckets:{
  core:{limit:100,used:3,remaining:97,resetAt:later},graphql:{limit:50,used:0,remaining:50,resetAt:soon},search:null,code_search:{limit:5,used:5,remaining:0,resetAt:later}}},
 drive:{source:'drive_storage_quota',period:'point_in_time',observedAt:at,accounts:[
  {id:'drive-1',observedAt:at,limitBytes:100,usageBytes:120,usageInDriveBytes:40,usageInDriveTrashBytes:5},
  {id:'drive-2',observedAt:'2026-01-01T11:00:00Z',limitBytes:null,usageBytes:0,usageInDriveBytes:0,usageInDriveTrashBytes:0}]},
 vidiq:{source:'vidiq_credit_balance',period:'current_credit_balance',observedAt:at,type:'limited',totalCredits:12,renewableCredits:7,maxRenewableCredits:10,renewableResetsAt:'2026-01-01T13:00:00.123456Z',addOnCredits:5,maxAddOnCredits:10}
});
const get=(v=fixture(),t=now,updated=v.observedAt)=>projectProviderObservations({payload:JSON.stringify(v),updated},t);
test('one explicit owner-only source row, exact labels and non-inferred values',()=>{
 assert.equal(PROVIDER_OBSERVATIONS_ROW,'provider_observations');
 const v=get();assert.equal(v.observedAt,'2026-01-01T12:00:00.000Z');
 assert.equal(v.github.buckets.core.remaining,97);assert.equal(v.github.buckets.graphql.used,0);assert.equal(v.github.buckets.search,null);
 assert.equal(v.github.buckets.code_search.remaining,0);assert.equal(v.github.buckets.core.status,'observed');
 assert.equal(v.drive.accounts[0].usageBytes,120);assert.equal(v.drive.accounts[0].limitBytes,100);assert.equal(v.drive.accounts[1].limitBytes,null);assert.equal(v.drive.accounts[1].usageBytes,0);
 assert.equal(v.vidiq.totalCredits,12);assert.equal(v.vidiq.renewableResetsAt,'2026-01-01T13:00:00.123456Z');
 assert.equal(v.vidiq.plan,undefined);assert.equal(v.github.total,undefined);assert.equal(v.drive.total,undefined);assert.equal(v.drive.accounts[0].email,undefined);
});
test('per-bucket reset and independent source snapshots age without fake freshness',()=>{
 const expired=get(fixture(),Date.parse(soon));
 assert.equal(expired.github.buckets.graphql.stale,true);assert.equal(expired.github.buckets.graphql.status,'stale');
 assert.equal(expired.github.buckets.core.stale,false);assert.equal(expired.github.stale,true);
 assert.equal(expired.github.buckets.graphql.remaining,50); // historical observation, not recomputed
 assert.equal(expired.drive.stale,false);
 const renewal=get(fixture(),Date.parse('2026-01-01T13:00:00.124Z'));
 assert.equal(renewal.vidiq.stale,true);assert.equal(renewal.vidiq.totalCredits,12);
 const age=get(fixture(),now+PROVIDER_OBSERVATIONS_MAX_AGE);
 assert.equal(age.github.stale,true);assert.equal(age.drive.stale,true);assert.equal(age.vidiq.stale,true);
 const partial=fixture();partial.github.observedAt='2026-01-01T11:00:00Z';
 assert.equal(get(partial).github.observedAt,'2026-01-01T11:00:00.000Z');
});
test('unknown values remain null; unlimited credit identity not inferred',()=>{
 const v=fixture();v.github.buckets.core={limit:null,used:null,remaining:null,resetAt:null};
 v.drive.accounts[0].limitBytes=null;v.drive.accounts[0].usageBytes=null;
 v.vidiq={...v.vidiq,type:'unlimited',totalCredits:null,renewableCredits:null,maxRenewableCredits:null,renewableResetsAt:null};
 const p=get(v);assert.equal(p.github.buckets.core.status,'unavailable');assert.equal(p.github.buckets.core.limit,null);
 assert.equal(p.drive.accounts[0].usageBytes,null);assert.equal(p.vidiq.type,'unlimited');assert.equal(p.vidiq.totalCredits,null);
 const only=fixture();only.github=null;only.vidiq=null;assert.equal(get(only).github,null);assert.equal(get(only).vidiq,null);
});
test('strict format and timestamp fences reject malformed snapshots, never leak unexpected values',()=>{
 const changes=[
  v=>{v.schema=2},v=>{v.apiKey='credential-not-accepted'},v=>{delete v.github;delete v.vidiq;v['github,vidiq']=null},
  v=>{v.github.buckets.enterprise_token_inventory={}},v=>{v.github.buckets.core.token='not-accepted'},
  v=>{v.github.buckets.core.used=-1},v=>{v.github.buckets.core.remaining=98},v=>{v.github.buckets.core.limit='100'},
  v=>{v.github.buckets.core.limit=1e12+1},v=>{v.github.buckets.core.resetAt='2030-01-01T00:00:00Z'},
  v=>{v.github.period='lifetime'},v=>{v.drive.accounts[0].email='not-accepted@example.invalid'},
  v=>{v.drive.accounts[0].id='googledrive_not-accepted'},v=>{v.drive.accounts[1].id='drive-1'},
  v=>{v.drive.accounts[0].usageBytes=1e15+1},v=>{v.drive.accounts[0].usageInDriveTrashBytes=41},
  v=>{v.drive.observedAt='2026-01-01T11:00:00Z'},v=>{v.vidiq.plan='Guess'},
  v=>{v.vidiq.totalCredits=13},v=>{v.vidiq.maxAddOnCredits=4},
  v=>{v.vidiq.type='unlimited'},v=>{v.vidiq.renewableResetsAt='2026-02-31T12:00:00Z'},
  v=>{v.observedAt='2026-01-01T12:00:06Z'},v=>{v.github.observedAt='2026-01-01T12:00:06Z'},
  v=>{v.github=null;v.drive=null;v.vidiq=null}
 ];
 for(const change of changes){const v=fixture();change(v);assert.equal(get(v),null,change.toString());}
 assert.equal(get(fixture(),now,'2026-01-01T12:00:01Z'),null);
 assert.equal(projectProviderObservations({payload:'{"x":'+JSON.stringify('x'.repeat(17000))+'}',updated:at},now),null);
 assert.equal(projectProviderObservations({payload:'not json',updated:at},now),null);
});

import {DatabaseSync} from 'node:sqlite';
import {projectProviderCapabilities,readProviderCapabilitySupplement} from '../worker/provider-capabilities.js';
const findCapability=(v,id)=>v.items.find(x=>x.id===id);
test('all provider capabilities retain fixed scopes and honest unavailable metrics',()=>{
 const p=projectProviderCapabilities({providerObservations:get(),
  cloudflare:{status:'ok',checkedAt:at,workers:{today:{requests:0}}},
  composioUsage:{source:'dashboard_observation',observedAt:at,accounts:[{toolCallsTotal:0}]}
 },null,now);
 assert.equal(p.schema,1);assert.equal(p.items.length,26);
 assert.equal(new Set(p.items.map(x=>x.id)).size,26);
 for(const id of ['cloudflare','github','composio','vidiq','google-drive']){
  const x=findCapability(p,id);assert.equal(x.status,'observed',id);assert.equal(x.connectionStatus,'unknown');assert.equal(x.activity,undefined);
 }
 for(const id of ['oracle-cloud','auth0','neon','gitlab','google-analytics','hugging-face','instagram','sentry','tiktok','discord-user','pypi','google-cloud','youtube','goatcounter','uptimerobot','discord','gmail','google-sheets','google-calendar','google-docs','vidiq-mcp']){
  const x=findCapability(p,id);assert.equal(x.status,'unavailable',id);assert.equal(x.observedAt,null);assert.equal(x.activity,undefined);assert(x.reason);
 }
 const aged=projectProviderCapabilities({providerObservations:get(fixture(),now+PROVIDER_OBSERVATIONS_MAX_AGE)},null,now+PROVIDER_OBSERVATIONS_MAX_AGE);
 assert.equal(findCapability(aged,'github').status,'stale');
});
test('registry metadata cannot masquerade as fresh API health or expose identities',()=>{
 const payload=JSON.stringify({schema:1,observedAt:at,items:[
  {toolkit:'github',status:'connected',privateAccounts:1,email:'private@example.test'},
  {toolkit:'youtube',status:'connected',privateAccounts:2,token:'SECRET_FIXTURE'},
  {toolkit:'uptimerobot',status:'not_connected',privateAccounts:0},
  {toolkit:'auth0',status:'not_connected',privateAccounts:0},
  {toolkit:'gitlab',status:'connected',privateAccounts:1},
  {toolkit:'google_analytics',status:'connected',privateAccounts:1},
  {toolkit:'hugging_face',status:'connected',privateAccounts:2},
  {toolkit:'instagram',status:'connected',privateAccounts:1},
  {toolkit:'neon',status:'connected',privateAccounts:1},
  {toolkit:'sentry',status:'connected',privateAccounts:1},
  {toolkit:'tiktok',status:'connected',privateAccounts:1},
  {toolkit:'discord',status:'connected',privateAccounts:1},
  {toolkit:'huggingface',status:'not_connected',privateAccounts:0},
  {toolkit:'googlesheets',status:'connected',privateAccounts:3},
  {toolkit:'googlesheets',status:'connected',privateAccounts:3}
 ]});
 const snapshot={registryPayload:payload,registryUpdated:at};
 let p=projectProviderCapabilities({},snapshot,now);
 const y=findCapability(p,'youtube');assert.equal(y.connectionStatus,'connected');assert.equal(y.status,'unavailable');assert.equal(y.observedAt,null);assert.equal(y.connectionStale,false);
 const auth0=findCapability(p,'auth0');assert.equal(auth0.connectionStatus,'not_connected');assert.equal(auth0.status,'unavailable');assert.equal(auth0.observedAt,null);assert.equal(auth0.activity,undefined);
 for(const id of ['gitlab','google-analytics','hugging-face','instagram','neon','sentry','tiktok','discord-user']){
  const x=findCapability(p,id);assert.equal(x.connectionStatus,'connected',id);assert.equal(x.status,'unavailable',id);assert.equal(x.observedAt,null);assert.equal(x.activity,undefined);
 }
 assert.equal(findCapability(p,'discord').connectionStatus,'unknown'); // user connection is not the bot
 assert.equal(findCapability(p,'uptimerobot').connectionStatus,'not_connected');
 assert.equal(findCapability(p,'google-sheets').connectionStatus,'unknown');
 for(const secret of ['private@example.test','SECRET_FIXTURE'])assert(!JSON.stringify(p).includes(secret));
 p=projectProviderCapabilities({},snapshot,now+27*3600000);assert.equal(findCapability(p,'youtube').connectionStale,true);assert.equal(findCapability(p,'youtube').status,'unavailable');
 p=projectProviderCapabilities({},{...snapshot,registryUpdated:soon},now);assert.equal(findCapability(p,'youtube').connectionStatus,'unknown');
});
test('one authorized local query returns only numeric saved activity, never provider quota or identifiers',async()=>{
 const raw=new DatabaseSync(':memory:');raw.exec(`
 CREATE TABLE workspace(id TEXT,payload TEXT,updated TEXT);
 CREATE TABLE project_mail_events(status TEXT,updated TEXT,recipient TEXT,message_id TEXT);
 CREATE TABLE discord_notice_outbox(status TEXT,created INTEGER,event_id TEXT);
 CREATE TABLE discord_notification_config(id INTEGER,enabled INTEGER,guild_id TEXT,channel_id TEXT);
 CREATE TABLE analytics_history(updated TEXT,payload TEXT);
 `);
 const reg={schema:1,observedAt:at,items:[{toolkit:'gmail',status:'connected',privateAccounts:1}]};
 raw.prepare('INSERT INTO workspace VALUES(?,?,?)').run('provider_registry',JSON.stringify(reg),at);
 raw.prepare('INSERT INTO project_mail_events VALUES(?,?,?,?)').run('sent',at,'private@example.test','SECRET_ID');
 raw.prepare('INSERT INTO project_mail_events VALUES(?,?,?,?)').run('pending',at,'private@example.test','OTHER_ID');
 raw.prepare('INSERT INTO project_mail_events VALUES(?,?,?,?)').run('sent','2025-11-01T12:00:00Z','private@example.test','OLD_ID');
 raw.prepare('INSERT INTO discord_notice_outbox VALUES(?,?,?)').run('accepted',now/1000,'DISCORD_PRIVATE');
 raw.prepare('INSERT INTO discord_notice_outbox VALUES(?,?,?)').run('uncertain',now/1000,'DISCORD_PRIVATE2');
 raw.prepare('INSERT INTO discord_notification_config VALUES(?,?,?,?)').run(1,1,'GUILD_ID','CHANNEL_ID');
 raw.prepare('INSERT INTO analytics_history VALUES(?,?)').run(at,JSON.stringify({status:'ok',views:432,videos:[{id:'PRIVATE_VIDEO',title:'PRIVATE_TITLE'}]}));
 let calls=0;
 const db={prepare(sql){calls++;const q=raw.prepare(sql);return{first:async()=>q.get(),bind:(...args)=>({first:async()=>q.get(...args)})}}};
 const owner=await readProviderCapabilitySupplement(db,{connections:true,delivery:true,youtube:true},now);
 assert.equal(calls,1);const result=projectProviderCapabilities({},owner,now);
 assert.deepEqual(findCapability(result,'gmail').activity.metrics,{accepted:1,pending:1,sending:0,uncertain:0,cancelled:0});
 assert.deepEqual(findCapability(result,'discord').activity.metrics,{accepted:1,pending:0,sending:0,uncertain:1,failed:0,cancelled:0});
 assert.deepEqual(findCapability(result,'youtube').activity.metrics,{views:432,videosObserved:1});
 assert.match(findCapability(result,'youtube').reason,/not YouTube API quota/);
 for(const v of [owner,result])for(const secret of ['private@example.test','SECRET_ID','OTHER_ID','OLD_ID','DISCORD_PRIVATE','GUILD_ID','CHANNEL_ID','PRIVATE_VIDEO','PRIVATE_TITLE'])assert(!JSON.stringify(v).includes(secret),secret);
 const ro=await readProviderCapabilitySupplement(db,{delivery:true},now);assert.equal(calls,2);
 const read=projectProviderCapabilities({},ro,now);assert.equal(findCapability(read,'gmail').activity.metrics.accepted,1);assert.equal(findCapability(read,'gmail').connectionStatus,'unknown');assert.equal(findCapability(read,'youtube').activity,undefined);
 const full=await readProviderCapabilitySupplement(db,{connections:true,delivery:true},now);assert.equal(calls,3);
 assert.equal(findCapability(projectProviderCapabilities({},full,now),'youtube').activity,undefined);
 assert.equal(await readProviderCapabilitySupplement(db,{},now),null);assert.equal(calls,3);
 const disabled=await readProviderCapabilitySupplement({prepare(){throw Error('missing migration')}},{connections:true,delivery:true,youtube:true},now);
 assert.equal(disabled,null);assert.equal(findCapability(projectProviderCapabilities({},disabled,now),'gmail').status,'unavailable');
});
