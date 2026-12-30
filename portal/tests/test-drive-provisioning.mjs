import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {discoverDriveIdentities,provisionDriveEnrollment,keyMetadata} from '../worker/drive-provider.js';
import {syncWorkflowDriveEnrollments,pruneVerifiedEnrollmentJournals,reconcileRegisteredWorkflowOwnerRoles} from '../../console/worker/workflow-drive-enrollments.js';
import {workflowKeyGrant,workflowEmailGrant,verifyWorkflowKey,resolveWorkflowKey,workflowKeyRebind,portalSessionGrant} from '../../console/worker/workflow-key-auth.js';
import {reconcileWorkflowOwnerRoles} from '../../console/worker/workflow-owner-role-install.js';
import {resolveKey,begin,verify as verifyOtp,beginEmail,verifyEmail,currentAccount,readCookie,sessionHash} from '../worker/auth.js';
import {portalUserAdmin,auditActor} from '../worker/portal-user-admin.js';
const owner='owner@example.test',email='new@example.test',profile='googledrive_new_fixture',config='ac_fixture',ownerId='A'.repeat(22);
const rootId='user-private-root',keyId='private-key-file',myRoot='my-drive-root',FOLDER='application/vnd.google-apps.folder';
const sha=x=>createHash('sha256').update(x).digest('hex'),md5=x=>createHash('md5').update(x).digest('hex');
function binding(db){return {prepare(sql){const make=(params=[])=>({bind(...a){return make(a)},first:async()=>db.prepare(sql).get(...params)??null,all:async()=>({results:db.prepare(sql).all(...params)}),run:async()=>({meta:{changes:Number(db.prepare(sql).run(...params).changes)}}),_run:()=>({meta:{changes:Number(db.prepare(sql).run(...params).changes)}})});return make()},async batch(stmts){db.exec('BEGIN');try{const out=stmts.map(s=>s._run());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}}}
async function fixture(verifyOwner=false){
 const p=new DatabaseSync(':memory:'),c=new DatabaseSync(':memory:');
 for(const f of ['0010_key_auth.sql','0013_drive_enrollments.sql','0014_drive_provisioning.sql','0015_drive_connection_authorizations.sql'])p.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 for(const f of readdirSync(new URL('../../console/migrations/',import.meta.url)).sort())c.exec(readFileSync(new URL('../../console/migrations/'+f,import.meta.url),'utf8'));
 const pdb=binding(p),cdb=binding(c),t=Math.floor(Date.now()/1000);
 const ownerRoot='owner-root',ownerProfile='googledrive_owner_fixture',ownerRef=sha(JSON.stringify(['workflow-run-creator-v1',ownerRoot,owner]));
 p.prepare("INSERT INTO portal_key_accounts VALUES(?,?,?,?,'approved','full',1,?,?)").run(ownerId,owner,ownerProfile,ownerRef,t,t);
 if(verifyOwner){
  c.prepare("INSERT INTO drive_profiles(id,email,label,payload,updated,active) VALUES(?,?,?,'{}',?,1)").run(ownerProfile,owner,'Owner',new Date().toISOString());
  c.prepare('INSERT INTO drive_access_keys VALUES(?,?,?,?,?,?)').run(ownerProfile,owner,'a'.repeat(64),ownerRoot,'owner-key','owner-generation');
  c.prepare('INSERT INTO monitor_permissions VALUES(?,?,?,?)').run(ownerProfile,owner,'full',new Date().toISOString());
  c.prepare('INSERT INTO workflow_drive_membership VALUES(?,?,?,?,?,1,0)').run(ownerProfile,owner,ownerRoot,'owner-generation',Date.now());
 }
 const env={WORKFLOW_OWNER_EMAIL:owner,WORKFLOW_DB:pdb,WORKFLOW_DRIVE_COMPOSIO_API_KEY:'dedicated-fake-credential',WORKFLOW_DRIVE_COMPOSIO_USER_ID:'dedicated-fake-user',WORKFLOW_DRIVE_COMPOSIO_AUTH_CONFIG_ID:config};
 const conn={id:'ca_fixture_new',word_id:profile,email},ownerConn={id:'ca_fixture_owner',word_id:ownerProfile,email:owner};
 const files=new Map([[myRoot,{id:myRoot,name:'My Drive',mimeType:FOLDER,ownedByMe:true,shared:false,trashed:false,parents:[]}],[ownerRoot,{id:ownerRoot,name:'subhajit-workflow',mimeType:FOLDER,ownedByMe:true,shared:false,trashed:false,parents:['root-owner']}],['owner-key',{id:'owner-key',name:'auth.subhajitkey',mimeType:'application/octet-stream',ownedByMe:true,shared:false,trashed:false,parents:[ownerRoot],size:'43',sha256Checksum:sha('owner-fixture-key')}]]);
 const acl={permissions:[{type:'user',role:'owner',emailAddress:email}]};
 let roots=0,keys=0,rawToken=null,rootLost=false,keyLost=false,skipKeyCreation=false,revokeOnCreate=false,badAcl=false;
 const fetcher=async(url,opts)=>{
  const u=new URL(url);assert.equal(u.origin,'https://backend.composio.dev');assert.equal(opts.headers['x-api-key'],env.WORKFLOW_DRIVE_COMPOSIO_API_KEY);
  if(u.pathname.endsWith('/connected_accounts')){
   assert.equal(u.searchParams.get('auth_config_ids'),config);assert.equal(u.searchParams.get('user_ids'),env.WORKFLOW_DRIVE_COMPOSIO_USER_ID);
   return Response.json({items:(verifyOwner?[conn,ownerConn]:[conn]).map(c=>({id:c.id,word_id:c.word_id,user_id:env.WORKFLOW_DRIVE_COMPOSIO_USER_ID,toolkit:{slug:'googledrive'},auth_config:{id:config},status:'ACTIVE',experimental:{account_type:'PRIVATE'}}))});
  }
  const b=JSON.parse(opts.body),a=b.arguments;assert.equal(b.user_id,env.WORKFLOW_DRIVE_COMPOSIO_USER_ID);assert([conn.id,ownerConn.id].includes(b.connected_account_id));const targetEmail=b.connected_account_id===ownerConn.id?owner:email;
  let d={};const slug=u.pathname.split('/').at(-1);
  if(slug==='GOOGLEDRIVE_GET_ABOUT')d={user:{emailAddress:targetEmail}};
  else if(slug==='GOOGLEDRIVE_GET_FILE_METADATA')d={...files.get(a.fileId==='root'?myRoot:a.fileId)};
  else if(slug==='GOOGLEDRIVE_LIST_PERMISSIONS')d=badAcl?{permissions:[...acl.permissions,{type:'anyone',role:'reader'}]}:{permissions:[{type:'user',role:'owner',emailAddress:targetEmail}]};
  else if(slug==='GOOGLEDRIVE_FIND_FILE'){
   const named=/name = '([^']+)'/.exec(a.q),parent=/'([^']+)' in parents/.exec(a.q)?.[1];
   d={files:[...files.values()].filter(f=>f.parents.includes(parent)&&!f.trashed&&(named?f.name===named[1]:f.mimeType!==FOLDER)),incompleteSearch:false};
  }else if(slug==='GOOGLEDRIVE_CREATE_FILE'){
   roots++;assert.equal(a.name,'subhajit-workflow');assert.equal(a.mimeType,FOLDER);assert.deepEqual(a.parents,[myRoot]);assert.match(a.description,/^Pidailey private workflow root [A-Za-z0-9_-]{22}$/);
   files.set(rootId,{id:rootId,name:a.name,mimeType:FOLDER,parents:[myRoot],description:a.description,ownedByMe:true,shared:false,trashed:false});
   if(rootLost)throw Error('fixture lost root response');d={id:rootId};
  }else if(slug==='GOOGLEDRIVE_CREATE_FILE_FROM_TEXT'){
   keys++;assert.equal(a.file_name,'auth.subhajitkey');assert.equal(a.mime_type,'application/octet-stream');assert.equal(a.parent_id,rootId);
   rawToken=a.text_content;assert.match(rawToken,/^[A-Za-z0-9_-]{43}$/);
   if(!skipKeyCreation)files.set(keyId,{id:keyId,name:a.file_name,mimeType:a.mime_type,parents:[rootId],ownedByMe:true,shared:false,trashed:false,size:'44',sha256Checksum:sha(rawToken+'\n'),md5Checksum:md5(rawToken+'\n')});
   if(revokeOnCreate)p.prepare("UPDATE portal_drive_enrollments SET status='revoked',access='none',revision=revision+1 WHERE email=?").run(email);
   if(keyLost||skipKeyCreation)throw Error('fixture lost file response');d={id:keyId};
  }else assert.fail('Unexpected operation '+slug);
  return Response.json({successful:true,data:d});
 };
 const rpc={discoverDriveIdentities:()=>discoverDriveIdentities(env,fetcher),provisionDriveEnrollment:id=>provisionDriveEnrollment(env,id,fetcher),keyMetadata:rs=>keyMetadata(env,rs,fetcher)};
 const cenv={WORKFLOW_OWNER_EMAIL:owner,DB:cdb,WORKFLOW_DB:pdb,WORKFLOW_DRIVE_PROVIDER:rpc};
 const sync=()=>syncWorkflowDriveEnrollments(cenv,Date.now());
 await syncWorkflowDriveEnrollments({...cenv,WORKFLOW_DRIVE_PROVIDER:{discoverDriveIdentities:rpc.discoverDriveIdentities}},Date.now());const enrolled=p.prepare('SELECT * FROM portal_drive_enrollments WHERE email=?').get(email);assert(enrolled);assert.equal(enrolled.status,'accepted');assert.equal(enrolled.access,'full');assert.equal(roots+keys,0);
 const origin='https://workflow.example.test',audit=await auditActor('portal',ownerId),auth={ownerEmail:owner,current:async()=>true,atomic:{sql:"EXISTS(SELECT 1 FROM portal_key_accounts WHERE id=? AND email=? AND access='full' AND status='approved')",params:[ownerId,owner]},audit,selfId:ownerId};
 const approve=(access='none')=>access==='full'?Promise.resolve(new Response(null,{status:200})):portalUserAdmin(new Request(origin+'/api/users',{method:'POST',headers:{origin}}),pdb,auth,{action:'access',id:enrolled.id,revision:enrolled.revision,confirmed:true,access});
 const release=()=>p.exec('UPDATE portal_drive_provisioning SET lease_until=0');
 return {p,c,env,cenv,files,sync,approve,release,enrolled,auth,pdb,cdb,origin,writes:()=>[roots,keys],raw:()=>rawToken,loseRoot:()=>{rootLost=true},restoreRoot:()=>{rootLost=false},loseKey:()=>{keyLost=true},restoreKey:()=>{keyLost=false},skipKey:()=>{skipKeyCreation=true},revokeDuring:()=>{revokeOnCreate=true},badAcl:()=>{badAcl=true},close:()=>{p.close();c.close()}};
}
async function verify(f){
 assert.deepEqual(f.writes(),[1,1]);
 const registered=f.c.prepare('SELECT * FROM drive_access_keys').get();assert.equal(registered.profile,profile);assert.equal(registered.email,email);assert.equal(registered.folder_id,rootId);assert.equal(registered.key_file_id,keyId);
 const raw=f.raw(),salt=sha('Pidailey Drive key v1:'+email),proof=Buffer.from(sha('Pidailey Drive token v2:'+salt+'\0'+raw),'hex').toString('base64url');
 assert.equal(registered.verifier,sha(proof));
 assert.equal(f.c.prepare('SELECT scheme FROM drive_key_proof_schemes').get().scheme,'sha256-token-v2');
 assert.equal(f.c.prepare('SELECT COUNT(*) n FROM monitor_permissions').get().n,0,'automatic provisioning never grants Full');
 assert.equal(f.p.prepare('SELECT COUNT(*) n FROM portal_key_accounts').get().n,1,'no new login session/account before OTP');
 assert(f.p.prepare('SELECT key_ready_at FROM portal_drive_enrollments WHERE email=?').get(email).key_ready_at);
 assert.equal(f.p.prepare('SELECT COUNT(*) n FROM portal_drive_provisioning').get().n,0,'verified journal scrubbed');
 const b={profile,email,keyCreated:registered.created};
 assert.equal((await workflowKeyGrant(f.cenv,b)).access,'none');
 assert.equal((await verifyWorkflowKey(f.cenv,b,proof)).scheme,'sha256-token-v2');
 const checks={sha:sha(raw),md5:md5(raw),shaLF:sha(raw+'\n'),md5LF:md5(raw+'\n'),shaCRLF:sha(raw+'\r\n'),md5CRLF:md5(raw+'\r\n')};
 assert.equal((await resolveWorkflowKey(f.cenv,checks)).scheme,'sha256-token-v2');
 assert(!JSON.stringify(f.c.prepare('SELECT * FROM drive_access_keys').all()).includes(raw));
 assert(!JSON.stringify(f.p.prepare('SELECT * FROM portal_drive_enrollments').all()).includes(raw));
 await f.sync();assert.deepEqual(f.writes(),[1,1]);
}
{
 const f=await fixture();assert.equal((await f.approve()).status,200);await f.sync();await verify(f);f.close();
}
{
 const f=await fixture(),t=Math.floor(Date.now()/1000),blocked='blocked@example.test',blockedProfile='googledrive_blocked_fixture',blockedId='B'.repeat(22),unseen='unseen-revoked@example.test',unseenProfile='googledrive_unseen_revoked_fixture';
 // The older accepted row represents a user later revoked at Console key
 // lifecycle level, while a second tombstone has no Workflow enrollment yet.
 f.p.prepare("INSERT INTO portal_drive_enrollments(id,email,provider_profile,auth_config_id,status,access,revision,created,updated,last_seen) VALUES(?,?,?,?,'accepted','full',2,?,?,?)").run(blockedId,blocked,blockedProfile,config,t-600,t-600,t-600);
 const tombstone=f.c.prepare("INSERT INTO drive_key_lifecycle(email,profile,folder_id,key_file_id,key_created,job,status,updated) VALUES(?,?,?,?,?,?,'revoked',?)");
 tombstone.run(blocked,blockedProfile,'revoked-root','revoked-key','revoked-generation','revoked-job',new Date().toISOString());
 tombstone.run(unseen,unseenProfile,'unseen-root','unseen-key','unseen-generation','unseen-job',new Date().toISOString());
 const provider=f.cenv.WORKFLOW_DRIVE_PROVIDER,discover=provider.discoverDriveIdentities;
 provider.discoverDriveIdentities=async()=>{const roster=await discover();return {...roster,identities:[{email:blocked,profile:blockedProfile},{email:unseen,profile:unseenProfile},...roster.identities]}};
 await f.approve();await f.sync();await verify(f);
 assert.equal(f.p.prepare('SELECT key_ready_at FROM portal_drive_enrollments WHERE email=?').get(blocked).key_ready_at,null,'revoked older enrollment must not provision');
 assert.equal(f.p.prepare('SELECT last_seen FROM portal_drive_enrollments WHERE email=?').get(blocked).last_seen,t-600,'reconnect does not refresh revoked enrollment');
 assert.equal(f.p.prepare('SELECT COUNT(*) n FROM portal_drive_enrollments WHERE email=?').get(unseen).n,0,'new tombstone must not create automatic enrollment');
 assert.equal(f.c.prepare('SELECT COUNT(*) n FROM drive_access_keys WHERE email IN (?,?)').get(blocked,unseen).n,0,'no revoked key regenerated');
 f.close();
}
{
 const f=await fixture();await f.approve();f.loseRoot();await assert.rejects(f.sync());assert.deepEqual(f.writes(),[1,0]);assert.equal(f.p.prepare('SELECT root_intent FROM portal_drive_provisioning').get().root_intent,1);
 f.restoreRoot();f.release();await f.sync();await verify(f);f.close();
}
{
 const f=await fixture();await f.approve();f.loseKey();await assert.rejects(f.sync());assert.deepEqual(f.writes(),[1,1]);
 const j=f.p.prepare('SELECT * FROM portal_drive_provisioning').get();assert.equal(j.key_intent,1);assert.equal(j.sha44,sha(f.raw()+'\n'));assert(!JSON.stringify(j).includes(f.raw()));
 f.restoreKey();f.release();await f.sync();await verify(f);f.close();
}
{
 const f=await fixture();await f.approve();f.skipKey();await assert.rejects(f.sync());f.release();await assert.rejects(f.sync());assert.deepEqual(f.writes(),[1,1]);assert.equal(f.c.prepare('SELECT COUNT(*) n FROM drive_access_keys').get().n,0);f.close();
}
{
 const f=await fixture();await f.approve();f.revokeDuring();await assert.rejects(f.sync());assert.equal(f.c.prepare('SELECT COUNT(*) n FROM drive_access_keys').get().n,0);assert.equal(f.p.prepare('SELECT status FROM portal_drive_enrollments').get().status,'revoked');f.close();
}
{
 const f=await fixture();await f.approve();f.badAcl();await assert.rejects(f.sync());assert.equal(f.writes()[1],0);assert.equal(f.c.prepare('SELECT COUNT(*) n FROM drive_access_keys').get().n,0);f.close();
}
{
 const f=await fixture();await f.approve();await f.sync();await verify(f);
 const k=f.c.prepare('SELECT * FROM drive_access_keys WHERE email=?').get(email),eid=f.enrolled.id,t=Math.floor(Date.now()/1000);
 const insert=(state,verifier,lease=null,until=0)=>f.p.prepare("INSERT INTO portal_drive_provisioning(enrollment_id,email,auth_config_id,root_id,root_intent,key_intent,key_file_id,key_created,verifier,status,lease_token,lease_until,updated) VALUES(?,?,?,?,1,1,?,?,?,?,?,?,?)").run(eid,email,config,k.folder_id,k.key_file_id,k.created,verifier,state,lease,until,t);
 insert('pending',k.verifier);assert.equal(await pruneVerifiedEnrollmentJournals(f.cenv),0);assert.equal(f.p.prepare('SELECT COUNT(*) n FROM portal_drive_provisioning').get().n,1);f.p.exec('DELETE FROM portal_drive_provisioning');
 insert('verified','b'.repeat(64));assert.equal(await pruneVerifiedEnrollmentJournals(f.cenv),0);assert.equal(f.p.prepare('SELECT COUNT(*) n FROM portal_drive_provisioning').get().n,1);f.p.exec('DELETE FROM portal_drive_provisioning');
 insert('verified',k.verifier,'active-lease',t+60);assert.equal(await pruneVerifiedEnrollmentJournals(f.cenv),0);f.p.exec('UPDATE portal_drive_provisioning SET lease_until=0');
 assert.equal(await pruneVerifiedEnrollmentJournals(f.cenv),1);assert.equal(f.p.prepare('SELECT COUNT(*) n FROM portal_drive_provisioning').get().n,0);f.close();
}
// End-to-end email-only path uses the real dedicated Console registration and
// membership grant, not a fabricated email match or legacy key login.
{
 const f=await fixture();await f.sync();const registered=f.c.prepare('SELECT * FROM drive_access_keys WHERE email=?').get(email);assert(registered);
 const shared={workflowKeyGrant:v=>workflowKeyGrant(f.cenv,v),workflowKeyRebind:(v,old,ref)=>workflowKeyRebind(f.cenv,v,old,ref),workflowEmailGrant:v=>workflowEmailGrant(f.cenv,v)};
 const penv={...f.env,WORKFLOW_ORIGIN:f.origin,WORKFLOW_AUTH_SECRET:'ab'.repeat(32),WORKFLOW_EMAIL_AUTH_ENABLED:'true',WORKFLOW_COMPOSIO_API_KEY:'gmail-fixture-key',WORKFLOW_COMPOSIO_USER_ID:'gmail-fixture-user',WORKFLOW_GMAIL_CONNECTION_ID:'gmail-fixture-connection',CONSOLE_SHARED:shared};
 const req=(path,data,cookie)=>new Request(f.origin+path,{method:'POST',headers:{origin:f.origin,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(data)});
 assert.equal((await beginEmail(req('/api/auth/email/start',{email:'unregistered@example.test'}),penv,null,()=>assert.fail('unregistered email must never send an OTP'))).status,401);
 let otp;const started=await beginEmail(req('/api/auth/email/start',{email:email.toUpperCase()}),penv,null,async(_,target,code)=>{assert.equal(target,email);otp=code;return true});
 assert.equal(started.status,202);assert.equal(f.p.prepare('SELECT COUNT(*) n FROM portal_key_accounts WHERE email=?').get(email).n,0,'provisioned identity is not yet an authenticated user');
 const challenge=(await started.json()).challenge;
 const logged=await verifyEmail(req('/api/auth/email/verify',{challenge,code:otp}),penv,null);assert.equal(logged.status,200);
 const cookie=logged.headers.get('set-cookie').split(';')[0],account=await currentAccount(req('/api/workspace',{},cookie),penv);
 assert.equal(account.email,email);assert.equal(account.access,'full');assert.equal(account.drive_profile,profile);assert.equal(account.status,'approved');
 assert.equal((await verifyEmail(req('/api/auth/email/verify',{challenge,code:otp}),penv,null)).status,400,'email OTP cannot be replayed');
 assert.equal(f.p.prepare('SELECT status,access FROM portal_key_accounts WHERE email=?').get(owner).access,'full');
 f.c.prepare('UPDATE workflow_drive_membership SET connected=0 WHERE profile=?').run(profile);
 assert.equal(await workflowEmailGrant(f.cenv,email),null);assert.equal(await currentAccount(req('/api/workspace',{},cookie),penv),null,'disconnected exact identity cannot retain a live session');
 f.close();
}
for(const role of ['read_only','full']){
 const f=await fixture(role!=='full');assert.equal((await f.approve(role)).status,200);await f.sync();
 const k=f.c.prepare('SELECT * FROM drive_access_keys WHERE email=?').get(email),b={profile,email,keyCreated:k.created};
 assert.equal(f.c.prepare('SELECT mode FROM monitor_permissions WHERE profile=?').get(profile).mode,role);
 assert.equal(f.c.prepare('SELECT outcome FROM workflow_owner_role_installations').get().outcome,'applied');assert.equal(f.c.prepare('SELECT authorization_source FROM workflow_owner_role_installations').get().authorization_source,role==='full'?'provider_connection':'manual_owner');assert.equal(f.c.prepare('SELECT COUNT(*) n FROM workflow_owner_role_confirmations').get().n,1);
 const raw=f.raw(),proof=Buffer.from(sha('Pidailey Drive token v2:'+sha('Pidailey Drive key v1:'+email)+'\0'+raw),'hex').toString('base64url');
 const shared={resolveWorkflowKey:checks=>resolveWorkflowKey(f.cenv,checks),verifyWorkflowKey:(v,p)=>verifyWorkflowKey(f.cenv,v,p),workflowKeyGrant:v=>workflowKeyGrant(f.cenv,v),workflowKeyRebind:(v,old,ref)=>workflowKeyRebind(f.cenv,v,old,ref)};
 const penv={...f.env,WORKFLOW_ORIGIN:f.origin,WORKFLOW_AUTH_SECRET:'ab'.repeat(32),WORKFLOW_EMAIL_AUTH_ENABLED:'true',WORKFLOW_COMPOSIO_API_KEY:'gmail-fixture-key',WORKFLOW_COMPOSIO_USER_ID:'gmail-fixture-user',WORKFLOW_GMAIL_CONNECTION_ID:'gmail-fixture-connection',CONSOLE_SHARED:shared};
 const req=(path,body,cookie)=>new Request(f.origin+path,{method:'POST',headers:{origin:f.origin,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
 const resolved=await resolveKey(req('/api/auth/key/resolve',{filename:'auth.subhajitkey',key:raw}),penv);assert.equal(resolved.status,200);const rc=await resolved.json();assert.equal(rc.scheme,'sha256-token-v2');
 assert.equal(rc.salt,sha('Pidailey Drive key v1:'+email));assert.equal((await verifyWorkflowKey(f.cenv,b,proof))?.access,role);
 let code;const started=await begin(req('/api/auth/key/start',{challenge:rc.challenge,proof}),penv,null,async(_,target,sent)=>{assert.equal(target,email);code=sent;return true});const sbody=await started.clone().json();assert.equal(started.status,202,JSON.stringify(sbody));const sc=await started.json();
 const logged=await verifyOtp(req('/api/auth/key/verify',{challenge:sc.challenge,code}),penv);assert.equal(logged.status,200);const cookies=logged.headers.get('set-cookie').split(';')[0];
 const account=await currentAccount(req('/api/workspace',{},cookies),penv);assert.equal(account.access,role);assert.equal(account.status,'approved');
 assert.equal((await portalSessionGrant(f.cenv,{id:account.id,revision:account.revision,sessionHash:sessionHash(penv,readCookie(req('/api/workspace',{},cookies)))})).access,role,'creator grant reflects approved role');
 // A later explicit Console change to None cannot replay the earlier owner decision.
 f.c.prepare("UPDATE monitor_permissions SET mode='none',updated=? WHERE profile=?").run(new Date().toISOString(),profile);await f.sync();assert.equal((await workflowKeyGrant(f.cenv,b)).access,'none');
 assert.equal(f.c.prepare('SELECT COUNT(*) n FROM workflow_owner_role_installations').get().n,1);f.close();
}
{
 const f=await fixture(true);await f.approve('full');
 // Preserve an existing read-only Console role, even when the enrollment
 // desired local role is Full. Explicit Console elevation remains separate.
 const t=Date.now(),k=f.c.prepare("INSERT INTO drive_profiles(id,email,label,payload,updated,active) VALUES(?,?,?,'{}',?,1)");k.run(profile,email,email,new Date(t).toISOString());
 f.c.prepare('INSERT INTO drive_access_keys VALUES(?,?,?,?,?,?)').run(profile,email,'d'.repeat(64),rootId,keyId,'existing-generation');
 f.c.prepare('INSERT INTO monitor_permissions VALUES(?,?,?,?)').run(profile,email,'read_only',new Date(t).toISOString());
 // This seeded existing credential has already been verified against the
 // dedicated private root/key, not the retired unmanaged roster.
 f.c.prepare('INSERT INTO workflow_drive_membership VALUES(?,?,?,?,?,1,1)').run(profile,email,rootId,'existing-generation',t);
 await f.sync();assert.deepEqual(f.writes(),[0,0]);assert.equal(f.c.prepare('SELECT mode FROM monitor_permissions WHERE profile=?').get(profile).mode,'read_only');assert.equal(f.c.prepare('SELECT outcome FROM workflow_owner_role_installations').get().outcome,'preserved');f.close();
}
{
 const f=await fixture(true);const t=Date.now();f.c.prepare("INSERT INTO drive_profiles(id,email,label,payload,updated,active) VALUES(?,?,?,'{}',?,1)").run(profile,email,email,new Date(t).toISOString());
 const keyCreated='previous-generation';f.c.prepare('INSERT INTO drive_access_keys VALUES(?,?,?,?,?,?)').run(profile,email,'d'.repeat(64),rootId,keyId,keyCreated);
 f.c.prepare('INSERT INTO monitor_permissions VALUES(?,?,?,?)').run(profile,email,'none',new Date(t-60000).toISOString());
 f.c.prepare('INSERT INTO workflow_drive_membership VALUES(?,?,?,?,?,1,1)').run(profile,email,rootId,keyCreated,t);
 const member='B'.repeat(22),oref=sha(JSON.stringify(['workflow-run-creator-v1',rootId,email]));
 f.p.prepare("INSERT INTO portal_key_accounts VALUES(?,?,?,?,'revoked','none',1,?,?)").run(member,email,profile,oref,Math.floor(t/1000),Math.floor(t/1000));
 f.p.prepare("UPDATE portal_drive_enrollments SET status='registered' WHERE email=?").run(email);
 const roster={authConfig:config,identities:[{email,profile}]};assert.equal(await reconcileWorkflowOwnerRoles(f.cenv,roster),0,'prior pending account must not grant without its exact verified connection migration');
 const response=await portalUserAdmin(new Request(f.origin+'/api/users',{method:'POST',headers:{origin:f.origin}}),f.pdb,f.auth,{action:'approve',id:member,revision:1,confirmed:true,access:'read_only'});assert.equal(response.status,200);
 const roleRun=await reconcileRegisteredWorkflowOwnerRoles({...f.cenv,WORKFLOW_DRIVE_PROVIDER:{discoverDriveIdentities:()=>{throw Error('must not scan enrollment roster')}}});assert.equal(roleRun.applied,1);assert.equal(f.c.prepare('SELECT mode FROM monitor_permissions WHERE profile=?').get(profile).mode,'read_only');f.close();
}
{
 const f=await fixture(true);await f.approve('full');
 const original=f.cenv.DB.prepare.bind(f.cenv.DB);let raced=false;
 f.cenv.DB.prepare=sql=>{
  const p=original(sql);
  if(!sql.startsWith('INSERT OR IGNORE INTO workflow_owner_role_installations'))return p;
  return {...p,bind(...args){const stmt=p.bind(...args);return {...stmt,async run(){const result=await stmt.run();if(!raced){raced=true;f.p.prepare("UPDATE portal_drive_enrollments SET status='revoked',access='none',revision=revision+1 WHERE email=?").run(email)}return result}}}};
 };
 await f.sync();assert(raced);assert.equal(f.c.prepare('SELECT mode FROM monitor_permissions WHERE profile=?').get(profile).mode,'none');
 assert.equal(f.c.prepare('SELECT COUNT(*) n FROM workflow_owner_role_reverts').get().n,1);
 assert.equal(f.c.prepare('SELECT COUNT(*) n FROM workflow_owner_role_confirmations').get().n,0);f.close();
}
console.log('PASS: exact verified journal cleanup, automatic Full and explicit owner read-only after Key+OTP, no replay, existing roles preserved, revoked-only restoration.');
console.log('PASS: authorized native V2 setup, exact Auth Config/owner-private root+key, verifier-only intent before writes, lost root/key response recovery without duplicates, ambiguous absent key blocked, revoke race and ACL failure deny, exact registry and explicit None override.');
