// Real beginEmail/verification routes, SQLite and private service fixtures only.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {beginEmail,verifyEmail} from '../worker/auth.js';
const db=new DatabaseSync(':memory:');
for(const f of readdirSync(new URL('../migrations/',import.meta.url)).sort())db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
const database={prepare(sql){const p=(args=[])=>({bind(...a){return p(a)},first:async()=>db.prepare(sql).get(...args)??null,run:async()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}}),_run:()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}})});return p()},async batch(stmts){db.exec('BEGIN');try{const out=stmts.map(s=>s._run());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}};
const origin='https://workflow.example.test',email='member@example.test',other='other@example.test';
const grant={email,profile:'googledrive_member',keyCreated:'generation-1',ownerRef:'ab'.repeat(32),access:'full'};
const mismatch={...grant,ownerRef:'de'.repeat(32)};
let current=null, recoveryCalls=[], mail=[], lookupCalls=[], recover=async()=>null;
const rpc={workflowEmailGrant:async requested=>{lookupCalls.push(requested);return requested===email?current:null},workflowKeyGrant:async()=>current,workflowKeyRebind:async()=>false,recoverWorkflowEmailGrant:async(...args)=>{assert.equal(args.length,1);recoveryCalls.push(args[0]);return recover(args[0])}};
const env={WORKFLOW_DB:database,WORKFLOW_ORIGIN:origin,WORKFLOW_AUTH_SECRET:'f2'.repeat(32),WORKFLOW_EMAIL_AUTH_ENABLED:'true',WORKFLOW_OWNER_EMAIL:'owner@example.test',WORKFLOW_COMPOSIO_API_KEY:'synthetic',WORKFLOW_COMPOSIO_USER_ID:'synthetic',WORKFLOW_GMAIL_CONNECTION_ID:'synthetic',CONSOLE_SHARED:rpc};
const send=async(_,to,code)=>{assert.equal(to,email);assert.match(code,/^\d{6}$/);mail.push({email:to,code});return true};
const req=(body,ip='192.0.2.1',site=origin)=>new Request(origin+'/api/auth/email/start',{method:'POST',headers:{origin:site,'content-type':'application/json','CF-Connecting-IP':ip},body:JSON.stringify(body)});
const start=(address=email,ip='192.0.2.1')=>beginEmail(req({email:address},ip),env,{},send);
const denied=async(response)=>{const r=await response;assert.equal(r.status,401,await r.clone().text());assert.deepEqual(await r.json(),{error:'Account is not available.'})};
const reset=()=>{db.exec('DELETE FROM portal_key_limits; DELETE FROM portal_key_challenges; DELETE FROM portal_key_accounts; DELETE FROM portal_drive_enrollments');recoveryCalls=[];lookupCalls=[];mail=[];current=null;recover=async()=>null};
const oldFetch=globalThis.fetch;
globalThis.fetch=async()=>{throw Error('No live network permitted')};
try{
 // Normal grants bypass recovery, invalid request never invokes it.
 reset();current=grant;assert.equal((await start()).status,202);assert.equal(mail.length,1);assert.deepEqual(recoveryCalls,[]);
 reset();await denied(beginEmail(req({email,password:'extra'}),env,{},send));assert.equal((await beginEmail(req({email},'192.0.2.1','https://evil.test'),env,{},send)).status,403);await denied(start('malformed'));assert.deepEqual(recoveryCalls,[]);assert.equal(mail.length,0);
 // Only provider-proved recovered grant that survives ordinary independent grant re-read issues a challenge.
 reset();recover=async requested=>{assert.equal(requested,email);current=grant;return grant};const accepted=await start(' MEMBER@EXAMPLE.TEST ');assert.equal(accepted.status,202,await accepted.clone().text());assert.deepEqual(recoveryCalls,[email]);assert.deepEqual(lookupCalls,[email,email,email,email]);assert.equal(mail.length,1);
 const challenge=(await accepted.json()).challenge;current=null;
 const verified=await verifyEmail(req({challenge,code:mail[0].code}),env,{});
 assert.equal(verified.status,400);assert.deepEqual(recoveryCalls,[email]); // no recovery in verification
 // Unregistered, forged, mismatched, stale or unavailable recovery cannot send mail.
 for(const fixture of [async()=>null, async()=>grant, async()=>{current=mismatch;return grant},async()=>({...grant,email:other}),async()=>({profile:grant.profile,email}),async()=>{throw Error('private provider error')}]){reset();recover=fixture;await denied(start());assert.equal(mail.length,0);assert.equal(db.prepare('SELECT count(*) n FROM portal_key_challenges').get().n,0)}
 reset();current={...grant,email:other};await denied(start());assert.deepEqual(recoveryCalls,[]);
 // Local revocation prevents any enrollment recovery.
 reset();db.prepare("INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) VALUES('synthetic',?,?,?,'revoked','none',1,1,1)").run(email,grant.profile,grant.ownerRef);await denied(start());assert.deepEqual(recoveryCalls,[]);assert.equal(mail.length,0);
 // Fallback-specific caps use opaque HMAC buckets and generic denial, normal grant unaffected.
 reset();for(let i=0;i<6;i++)await denied(start(email,'192.0.2.'+(i+1)));assert.equal(recoveryCalls.length,2);assert.equal(mail.length,0);
 assert(!db.prepare("SELECT bucket FROM portal_key_limits WHERE bucket LIKE 'email-recover-%'").all().some(row=>row.bucket.includes(email)));
 reset();for(let i=0;i<6;i++)await denied(start('unknown'+i+'@example.test','192.0.2.'+(i+1)));assert.equal(recoveryCalls.length,3);current=grant;assert.equal((await start(email,'192.0.2.99')).status,202);assert.equal(mail.length,1);
 console.log('PASS missing-activation email login: exact recovery, authoritative grant re-read, unknown/malformed/mismatch/revocation/verify denial, fallback quotas, no live calls');
}finally{globalThis.fetch=oldFetch;db.close()}
