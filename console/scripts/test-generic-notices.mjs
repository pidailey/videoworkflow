import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker,{processInbox} from '../worker/index.js';
import {validateGenericObservation} from '../worker/generic-notice-observation.js';
import {validNoticeDetails} from '../worker/discord-protocol.js';
const raw=new DatabaseSync(':memory:');
for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
const DB={prepare(sql){const p=raw.prepare(sql),bind=(...a)=>({first:async()=>p.get(...a),all:async()=>({results:p.all(...a)}),run:async()=>({meta:p.run(...a)})});return {bind,...bind()}},batch:async items=>{raw.exec('BEGIN');try{const out=[];for(const i of items)out.push(await i.run());raw.exec('COMMIT');return out}catch(e){raw.exec('ROLLBACK');throw e}}};
const secret='synthetic-snapshot-secret-for-generic-notices',env={DB,GITHUB_SNAPSHOT_SECRET:secret,DISCORD_NOTIFICATION_POLICY_READY:'true',DISCORD_INTERACTIONS_READY:'true',DISCORD_APPLICATION_ID:'123456789012345678',DISCORD_PUBLIC_KEY:'a'.repeat(64)};
const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
const epoch=()=>Math.floor(Date.now()/1000);
raw.prepare("UPDATE discord_notification_config SET enabled=1,category_mask=31,guild_id='123456789012345679',channel_id='123456789012345680',details_enabled=1,updated=? WHERE id=1").run(epoch()-100);
let seq=0;
async function signed(generic,{bad=false,observedAt,newSequence}={}){
 const sequence=newSequence??++seq,head=sequence.toString(16).padStart(40,'0'),delivery='generic-fixture-'+seq+'-'+sequence+(bad?'-bad':'');
 const value={schema:1,repository_id:1510420184,owner_id:316597086,ref:'refs/heads/main',head,delivery,sequence,observedAt:observedAt??new Date(Date.now()+seq).toISOString(),runs:[],generic};
 const body=JSON.stringify(value),signature=bad?'0'.repeat(64):Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(body))).toString('hex');
 const response=await worker.fetch(new Request('https://console.pidailey.workers.dev/hooks/snapshot',{method:'POST',headers:{'content-type':'application/json','X-Pidailey-Snapshot-Signature':'sha256='+signature},body}),env);
 if(response.status===202){await processInbox(env);assert.equal(raw.prepare('SELECT status FROM sync_inbox WHERE id=?').get('snapshot:'+delivery).status,'done')}
 return response.status;
}
const r=(instance='a'.repeat(64),events=[])=>({pipeline:'builder',instance,custom:true,specs:[{deps:[],gate:true},{deps:[1],gate:true}],events});
const assign={action:'assign',changes:[{step:1,agent:'Gemini'},{step:2,agent:'Claude'}]},approve=i=>({action:'approve',step:i}),claim=(i,agent)=>({action:'claim',step:i,agent}),complete=(i,agent)=>({action:'complete',step:i,agent});
const first=[assign,approve(1),claim(1,'Gemini'),complete(1,'Gemini')],full=[...first,approve(2),claim(2,'Claude'),complete(2,'Claude')];
const notices=()=>raw.prepare("SELECT event_id,category,details_json FROM discord_notice_outbox WHERE event_id LIKE 'generic:%' ORDER BY rowid").all();
assert.equal(await signed([r(undefined,first)]),202);assert.equal(notices().length,0,'first snapshot is baseline');
assert.equal(await signed([r(undefined,full)],{bad:true}),403);assert.equal(notices().length,0);
assert.equal(await signed([r(undefined,full)]),202);
assert.deepEqual(notices().map(x=>x.category),['handoff','workflow_complete']);
assert.equal(await signed([r(undefined,full)]),202);assert.equal(notices().length,2,'same revision cannot duplicate');
const b='b'.repeat(64);assert.equal(await signed([r(undefined,full),r(b,first)]),202);
assert.deepEqual(notices().slice(2).map(x=>x.category),['run_connected','approval_waiting','handoff','stage_completed','approval_waiting']);
for(const n of notices()){assert.match(n.event_id,/^generic:[a-f0-9]{64}$/);const detail=JSON.parse(n.details_json);assert(validNoticeDetails(detail,n.category));assert.equal(detail.pipeline,'builder');assert(!('run' in detail));assert(!('owner' in detail));assert(!('quote' in detail))}
assert.equal(await signed([r(undefined,full)]),202);const count=notices().length;
assert.equal(await signed([r(undefined,full),r(b,full)]),202);assert.equal(notices().length,count,'inactive instance must baseline, not replay');
const c='c'.repeat(64);
raw.prepare('UPDATE discord_notification_config SET generation=generation+1,updated=? WHERE id=1').run(epoch()-2);
assert.equal(await signed([r(undefined,full),r(b,full),r(c,first)]),202);assert.equal(notices().length,count,'first observation in new consent generation is baseline');
assert.equal(await signed([r(undefined,full),r(b,full),r(c,full)]),202);assert.deepEqual(notices().slice(count).map(x=>x.category),['handoff','workflow_complete']);
const n=notices().length;
// Malformed signed optional generic payload cannot authorize an event or
// interrupt the independent native snapshot. No partial generic overwrite.
assert.equal(await signed([{...r('d'.repeat(64)),objective:'synthetic private'}]),202);assert.equal(notices().length,n);
assert.throws(()=>validateGenericObservation([r('e'.repeat(64),[claim(1,'Gemini')])]),/Invalid generic observation/);
assert.throws(()=>validateGenericObservation([{...r(),specs:[{deps:[1],gate:true}]}]),/Invalid generic observation/);
assert.equal(await signed([r(undefined,[assign])]),202);assert.equal(notices().length,n,'regressed cursor is not replayed');
console.log('PASS: signed exact generic observations, baseline, missed revisions, all five categories, opaque details, rebind, replay and malformed payload isolation.');
