import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash,pbkdf2Sync} from 'node:crypto';
import {applyRoster} from '../../console/worker/studio.js';
import consoleWorker from '../../console/worker/index.js';
import {readWorkflowKeyMetadata,privateDriveAccounts} from '../../console/worker/native-sync.js';
import {resolveWorkflowKey,verifyWorkflowKey,workflowKeyGrant,workflowKeyRebind,portalSessionGrant,refreshWorkflowKeyMembership} from '../../console/worker/workflow-key-auth.js';
const sha=x=>createHash('sha256').update(x).digest('hex'),md5=x=>createHash('md5').update(x).digest('hex');
const raw=new DatabaseSync(':memory:'),p=new DatabaseSync(':memory:');
for(const f of readdirSync(new URL('../../console/migrations/',import.meta.url)).sort())raw.exec(readFileSync(new URL('../../console/migrations/'+f,import.meta.url),'utf8'));
p.exec(readFileSync(new URL('../migrations/0010_key_auth.sql',import.meta.url),'utf8'));
function binding(db){return {prepare(sql){const make=(params=[])=>({bind(...a){return make(a)},first:async()=>db.prepare(sql).get(...params)??null,all:async()=>({results:db.prepare(sql).all(...params)}),run:async()=>({meta:{changes:Number(db.prepare(sql).run(...params).changes)}}),_run:()=>({meta:{changes:Number(db.prepare(sql).run(...params).changes)}})});return make()},async batch(stmts){db.exec('BEGIN');try{const out=stmts.map(s=>s._run());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}}}
const env={DB:binding(raw),WORKFLOW_DB:binding(p),COMPOSIO_API_KEY:'fixture-not-real-credential',COMPOSIO_USER_ID:'fixture-owner',CLOUDFLARE_CONNECTION_ID:'cloudflare_fixture'};
const rows=['first','second'].map((name,i)=>{
 const email=name+'@example.test',profile='googledrive_'+name,key=Buffer.alloc(32,i+11).toString('base64url'),salt=sha('Pidailey Drive key v1:'+email),proof=pbkdf2Sync(key,'Pidailey Studio key v1:'+salt,600000,32,'sha256').toString('base64url');
 return {id:'ca_fixture_'+i,email,profile,key,salt,proof,keyCreated:'generation-'+i,folder_id:'folder-'+i,key_file_id:'file-'+i,access:i===0?'full':'read_only'};
});
const [one,two]=rows;
const grants=rows.map(r=>({id:r.profile,email:r.email,label:'Fixture'}));
await applyRoster(env.DB,{roster:grants,drives:grants.map(g=>({...g,files:[]}))});
for(const r of rows){raw.prepare('INSERT INTO drive_access_keys VALUES(?,?,?,?,?,?)').run(r.profile,r.email,sha(r.proof),r.folder_id,r.key_file_id,r.keyCreated);raw.prepare('INSERT INTO monitor_permissions VALUES(?,?,?,?)').run(r.profile,r.email,r.access,new Date().toISOString())}
const calls=[];let metadataTransform=x=>x,accountTransform=x=>x,identityTransform=x=>x;
const fetcher=async(url,opts)=>{
 const u=new URL(url);assert.equal(u.origin,'https://backend.composio.dev');calls.push(u.pathname);
 if(u.pathname==='/api/v3/connected_accounts'){
  assert.equal(u.searchParams.get('user_ids'),env.COMPOSIO_USER_ID);assert.equal(u.searchParams.get('toolkit_slugs'),'googledrive');assert.equal(u.searchParams.get('account_type'),'PRIVATE');
  return Response.json({items:accountTransform(rows.map(r=>({id:r.id,word_id:r.profile,status:'ACTIVE',user_id:env.COMPOSIO_USER_ID,account_type:'PRIVATE',toolkit:{slug:'googledrive'}})))});
 }
 const request=JSON.parse(opts.body),r=rows.find(r=>r.id===request.connected_account_id);
 assert(r);assert.equal(request.user_id,env.COMPOSIO_USER_ID);assert(!opts.body.includes(r.key));assert(!opts.body.includes(r.proof));
 if(u.pathname.endsWith('/GOOGLEDRIVE_GET_ABOUT')){assert.equal(request.arguments.fields,'user(emailAddress)');return Response.json({successful:true,data:{user:{emailAddress:identityTransform(r.email)}}})}
 assert(u.pathname.endsWith('/GOOGLEDRIVE_GET_FILE_METADATA'));assert.equal(request.arguments.fileId,r.key_file_id);assert.match(request.arguments.fields,/sha256Checksum,md5Checksum/);assert(!Object.hasOwn(request.arguments,'alt'));
 const metadata={id:r.key_file_id,name:'auth.subhajitkey',mimeType:'application/octet-stream',parents:[r.folder_id],ownedByMe:true,shared:false,trashed:false,size:'43',sha256Checksum:sha(r.key),md5Checksum:md5(r.key)};
 return Response.json({successful:true,data:metadataTransform(metadata,r)});
};
const checks=r=>({sha:sha(r.key),md5:md5(r.key),shaLF:sha(r.key+'\n'),md5LF:md5(r.key+'\n'),shaCRLF:sha(r.key+'\r\n'),md5CRLF:md5(r.key+'\r\n')});
const match=r=>resolveWorkflowKey(env,checks(r),(e,rs)=>readWorkflowKeyMetadata(e,rs,fetcher));
const bind=r=>({profile:r.profile,email:r.email,keyCreated:r.keyCreated});
const ownerRef=r=>sha(JSON.stringify(['workflow-run-creator-v1',r.folder_id,r.email]));
const projection=r=>({...bind(r),ownerRef:ownerRef(r),access:r.access,scheme:'pbkdf2-sha256-600000-v1'});
try{
 assert.equal((await privateDriveAccounts(env,fetcher)).length,2);
 let m=await match(one);assert.deepEqual(m,{status:'matched',...projection(one),salt:one.salt});assert.deepEqual(await verifyWorkflowKey(env,bind(one),one.proof),projection(one));
 assert.equal(await verifyWorkflowKey(env,bind(one),two.proof),null);assert.equal(await verifyWorkflowKey(env,bind(two),one.proof),null);
 // V2 is explicitly marked on the exact new generation only. The old
 // profile remains byte-for-byte legacy PBKDF2.
 const v2proof=Buffer.from(sha('Pidailey Drive token v2:'+two.salt+'\0'+two.key),'hex').toString('base64url');
 raw.prepare('INSERT INTO drive_key_proof_schemes VALUES(?,?,?,?)').run(two.email,two.folder_id,two.keyCreated,'sha256-token-v2');
 raw.prepare('UPDATE drive_access_keys SET verifier=? WHERE profile=?').run(sha(v2proof),two.profile);
 assert.equal((await match(two)).scheme,'sha256-token-v2');
 assert.equal((await verifyWorkflowKey(env,bind(two),v2proof)).scheme,'sha256-token-v2');assert.equal(await verifyWorkflowKey(env,bind(two),two.proof),null);
 assert.equal((await match(one)).scheme,'pbkdf2-sha256-600000-v1');

 assert.equal((await match({...one,key:'A'.repeat(43)})).status,'invalid');
 // A private verified subset may omit disconnected legacy registrations.
 // The connected profile still resolves; the absent profile never matches.
 const subset=checks=>resolveWorkflowKey(env,checks,async(_,rows)=>rows.filter(r=>r.profile===one.profile).map(r=>({profile:r.profile,size:44,sha:sha(one.key+'\n'),md5:md5(one.key+'\n')})));
 assert.equal((await subset(checks(one))).status,'matched');
 assert.equal((await subset(checks(two))).status,'invalid');
 assert.equal((await resolveWorkflowKey(env,checks(one),async()=>[])).status,'invalid');
 assert.equal((await resolveWorkflowKey(env,checks(one),async()=>[{profile:'googledrive_unregistered',size:44,sha:sha(one.key+'\n')}])).status,'unavailable');

 assert(!JSON.stringify(m).includes(one.key));assert(!JSON.stringify(m).includes(one.proof));
 // Provider metadata only (including legacy file MIME/name compatibility).
 metadataTransform=x=>({...x,name:'key.subhajitkey',mimeType:'text/plain',sha256Checksum:undefined});assert.equal((await match(two)).status,'matched');
 metadataTransform=(x,r)=>r===one?{...x,sha256Checksum:'0'.repeat(64)}:x;assert.equal((await match(one)).status,'invalid','SHA wins over lower-strength selector');
 metadataTransform=x=>({...x,sha256Checksum:sha(one.key),md5Checksum:md5(one.key)});assert.equal((await match(one)).status,'invalid','ambiguous selector');
 // The existing registered Drive files are 44 bytes: single LF after
 // canonical token. Also test CRLF and size/checksum mismatch rejection.
 metadataTransform=(x,r)=>({...x,size:'44',sha256Checksum:sha(r.key+'\n'),md5Checksum:md5(r.key+'\n')});
 assert.equal((await match(one)).status,'matched');assert.equal((await match(two)).status,'matched');
 metadataTransform=(x,r)=>({...x,size:'45',sha256Checksum:sha(r.key+'\r\n'),md5Checksum:md5(r.key+'\r\n')});
 assert.equal((await match(one)).status,'matched');
 metadataTransform=(x,r)=>({...x,size:'44',sha256Checksum:undefined,md5Checksum:md5(r.key+'\n')});
 assert.equal((await match(two)).status,'matched');
 metadataTransform=x=>({...x,size:'44'});assert.equal((await match(one)).status,'invalid');
 for(const delta of [{shared:true},{trashed:true},{ownedByMe:false},{parents:['wrong']},{size:'46'},{name:'unregistered.key'},{sha256Checksum:undefined,md5Checksum:undefined}]){
  metadataTransform=(x,r)=>r===one?{...x,...delta}:x;assert.equal((await match(one)).status,'unavailable');
 }
 metadataTransform=x=>x;identityTransform=()=>two.email;assert.equal((await match(one)).status,'unavailable');identityTransform=x=>x;
 accountTransform=items=>[...items,{...items[0],user_id:'alien'}];assert.equal((await match(one)).status,'unavailable');accountTransform=x=>x;
 // Current key/session authorization independently rechecks active role,
 // roster freshness, key generation and uniqueness without provider reads.
 const sessionHash='d'.repeat(64),id='A'.repeat(22),now=Math.floor(Date.now()/1000);
 p.prepare("INSERT INTO portal_key_accounts VALUES(?,?,?,?,'approved','full',1,?,?)").run(id,one.email,one.profile,ownerRef(one),now,now);
 p.prepare('INSERT INTO portal_key_sessions VALUES(?,?,?,?,?)').run(sessionHash,id,one.keyCreated,now+60,now);
 const auth={id,revision:1,sessionHash};
 assert.equal((await portalSessionGrant(env,auth)).access,'full');
 assert.equal((await portalSessionGrant(env,auth)).drive_profile,one.profile);
 // A dedicated provider observation is separate from the old Console
 // roster: a disconnected legacy profile retains its DB grant but cannot
 // keep a Workflow token/session alive.
 const bridgeEnv={...env,WORKFLOW_DRIVE_PROVIDER:{}};
 // Consecutive simulated provider observations must have distinct times.
 // Production CAS rejects equal/stale timestamps deliberately; a fast
 // runner can complete the synthetic disconnect/reconnect in the same ms.
 const advanceObservation=async()=>{
  const latest=raw.prepare('SELECT MAX(observed_at) AS t FROM workflow_drive_membership').get().t;
  while(latest!==null&&Date.now()<=latest)await new Promise(r=>setTimeout(r,1));
 };
 assert.equal(await portalSessionGrant(bridgeEnv,auth),null,'no verified dedicated membership yet');
 const subsetMeta=async()=>[{profile:one.profile,size:44,sha:sha(one.key+'\n'),md5:md5(one.key+'\n')}];
 await advanceObservation();assert.equal((await resolveWorkflowKey(bridgeEnv,checks(one),subsetMeta)).status,'matched');
 assert.equal((await portalSessionGrant(bridgeEnv,auth)).access,'full');
 assert.equal(await workflowKeyGrant(bridgeEnv,bind(two)),null,'legacy roster cannot authorize absent dedicated connection');
 await advanceObservation();await refreshWorkflowKeyMembership(bridgeEnv,async()=>[]);
 assert.equal(await portalSessionGrant(bridgeEnv,auth),null,'disconnection denies an existing Workflow session');
 assert.equal(raw.prepare('SELECT mode FROM monitor_permissions WHERE profile=?').get(one.profile).mode,'full','disconnection does not erase stored grant');
 await advanceObservation();await refreshWorkflowKeyMembership(bridgeEnv,subsetMeta);
 assert.equal((await portalSessionGrant(bridgeEnv,auth)).access,'full');
 raw.prepare('UPDATE workflow_drive_membership SET observed_at=? WHERE profile=?').run(Date.now()-36*60000,one.profile);
 assert.equal(await portalSessionGrant(bridgeEnv,auth),null,'stale dedicated observation cannot authorize');
 await advanceObservation();await refreshWorkflowKeyMembership(bridgeEnv,subsetMeta);
 assert.equal((await portalSessionGrant(bridgeEnv,auth)).access,'full');
 // An unrelated For You connector refresh (even an empty roster) cannot
 // deactivate an exact dedicated verified registered owner. Restore an
 // already deactivated historical registration only after metadata proof.
 assert.equal(raw.prepare('SELECT managed FROM workflow_drive_membership WHERE profile=?').get(one.profile).managed,1);
 await applyRoster(env.DB,{roster:[],drives:[]});
 assert.equal(raw.prepare('SELECT active FROM drive_profiles WHERE id=?').get(one.profile).active,1);
 assert.equal(raw.prepare('SELECT active FROM drive_profiles WHERE id=?').get(two.profile).active,0);
 raw.prepare("UPDATE workspace SET updated='2000-01-01' WHERE id='drive_roster'").run();
 raw.prepare('UPDATE drive_profiles SET active=0 WHERE id=?').run(one.profile);
 assert.equal(await portalSessionGrant(bridgeEnv,auth),null);
 await advanceObservation();assert.equal((await resolveWorkflowKey(bridgeEnv,checks(one),subsetMeta)).status,'matched');
 assert.equal(raw.prepare('SELECT active FROM drive_profiles WHERE id=?').get(one.profile).active,1);
 assert.equal((await portalSessionGrant(bridgeEnv,auth)).access,'full');
 const origin='https://console.pidailey.workers.dev',request=(path,body,cookie)=>consoleWorker.fetch(new Request(origin+path,{method:body?'POST':'GET',headers:{...(body?{origin,'content-type':'application/json'}:{}),...(cookie?{cookie}:{})},...(body?{body:JSON.stringify(body)}:{})}),bridgeEnv);
 const ch=await request('/auth/drive-challenge',{email:one.email});assert.equal(ch.status,200);
 const unlocked=await request('/auth/drive-unlock',{email:one.email,proof:one.proof});assert.equal(unlocked.status,200);
 const session=unlocked.headers.get('set-cookie').split(';')[0];
 assert.equal((await request('/api/dashboard',null,session)).status,200);
 assert.equal((await request('/api/monitor-permissions',null,session)).status,200);
 assert.equal((await request('/auth/drive-challenge',{email:two.email})).status,503,'legacy stale roster still blocks unrelated identity');
 await advanceObservation();await refreshWorkflowKeyMembership(bridgeEnv,async()=>[]);
 assert.equal(await portalSessionGrant(bridgeEnv,auth),null);
 assert.notEqual((await request('/api/dashboard',null,session)).status,200);
 // Roster freshness cannot override a known dedicated disconnect.
 await applyRoster(env.DB,{roster:grants,drives:grants.map(g=>({...g,files:[]}))});
 assert.notEqual((await request('/auth/drive-challenge',{email:one.email})).status,200);
 await advanceObservation();await refreshWorkflowKeyMembership(bridgeEnv,subsetMeta);
 assert.equal((await portalSessionGrant(bridgeEnv,auth)).access,'full');

 assert.equal(await workflowKeyRebind(env,bind(one),two.profile,ownerRef(two)),false);
 assert.equal(await workflowKeyRebind(env,bind(one),one.profile,ownerRef(one)),false);
 assert.equal(await portalSessionGrant(env,{...auth,revision:2}),null);
 raw.prepare("UPDATE monitor_permissions SET mode='read_only' WHERE profile=?").run(one.profile);
 assert.equal((await portalSessionGrant(env,auth)).access,'read_only');
 raw.prepare("UPDATE monitor_permissions SET mode='none' WHERE profile=?").run(one.profile);
 assert.equal((await workflowKeyGrant(env,bind(one))).access,'none');
 assert.equal((await portalSessionGrant(env,auth)).access,'none');
 raw.prepare("UPDATE drive_access_keys SET created='rotated' WHERE profile=?").run(one.profile);
 assert.equal(await workflowKeyGrant(env,bind(one)),null);assert.equal(await portalSessionGrant(env,auth),null);
 one.keyCreated='rotated';assert.equal((await match(one)).status,'matched');assert.equal((await verifyWorkflowKey(env,bind(one),one.proof)).profile,one.profile);
 raw.prepare("UPDATE drive_profiles SET email=? WHERE id=?").run(one.email,two.profile);
 assert.equal(await workflowKeyGrant(env,bind(one)),null);assert.equal((await match(one)).status,'invalid');
 raw.prepare("UPDATE drive_profiles SET email=? WHERE id=?").run(two.email,two.profile);
 raw.prepare("UPDATE drive_profiles SET active=0 WHERE id=?").run(one.profile);
 assert.equal(await workflowKeyGrant(env,bind(one)),null);
 raw.prepare("UPDATE workspace SET updated='2000-01-01' WHERE id='drive_roster'").run();
 assert.equal((await match(two)).status,'unavailable');assert.equal(await workflowKeyGrant(env,bind(two)),null);
 assert(calls.every(x=>/connected_accounts|GET_ABOUT|GET_FILE_METADATA/.test(x)));
 console.log('PASS: private bounded registered-key metadata, no file read, exact 600k proof, SHA preference, ambiguity/identity/ownership failures, grant revocation/rotation/roster checks.');
}finally{raw.close();p.close()}
