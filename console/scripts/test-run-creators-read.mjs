import {nativeGenesis,runLifecycle,creatorRunAvatar as lifecycleAvatar} from '../worker/run-lifecycle.js';
import {canonical as nativeCanonical,parseNative} from '../worker/canonical-manual-assignment.js';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {projectRunCreator,creatorCandidatePaths,creatorAvatarScope,readRunCreatorAvatar,creatorAvatarResponse} from '../worker/run-creators-read.js';
import {validAvatar,sharedAvatarBytes} from '../worker/profile-image.js';
import {universalPipelines,pipelineTransition,resolveCurrentCreatorMember,creatorRunAvatar} from '../worker/universal-pipelines.js';
import {sessionHash} from '../../portal/worker/auth.js';
import portal from '../../portal/worker/index.js';
import catalog from '../worker/pipeline-catalog.js';
import {WorkflowSharedRuns} from '../worker/workflow-portal.js';
import consoleWorker from '../worker/index.js';
import {applyRoster} from '../worker/studio.js';
import {keyPortalSchema,driveFixture,portalSessionFixture} from './key-auth-fixture.mjs';

const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
keyPortalSchema(db);
let afterRead=null;
const binding={prepare(sql){const make=(params=[])=>({bind(...p){return make(p)},first:async()=>{const v=db.prepare(sql).get(...params)??null;if(afterRead)await afterRead(sql);return v},all:async()=>({results:db.prepare(sql).all(...params)}),run:async()=>({success:true,meta:{changes:Number(db.prepare(sql).run(...params).changes)}})});return make()}};
const consoleRaw=new DatabaseSync(':memory:');
for(const file of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())consoleRaw.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
const DB={prepare(sql){const p=consoleRaw.prepare(sql),bind=(...args)=>({first:async()=>p.get(...args)??null,all:async()=>({results:p.all(...args)}),run:async()=>({meta:p.run(...args)})});return {bind,...bind()}},batch:async items=>{consoleRaw.exec('BEGIN');try{const out=[];for(const i of items)out.push(await i.run());consoleRaw.exec('COMMIT');return out}catch(e){consoleRaw.exec('ROLLBACK');throw e}}};
const origin='https://workflow.example.test',env={DB,WORKFLOW_DB:binding,WORKFLOW_ORIGIN:origin,WORKFLOW_AUTH_SECRET:'a3'.repeat(32),GITHUB_TOKEN:'github_pat_'+'x'.repeat(40)};
const now=Math.floor(Date.now()/1000),creator='C'.repeat(22),reader='R'.repeat(22),none='N'.repeat(22),pending='P'.repeat(22),token=x=>x.repeat(43),cookie=x=>'__Host-pidailey_workflow='+token(x);
function account(id,status,access){
 const registration=driveFixture(consoleRaw,{profile:'googledrive_creator_'+id[0],email:id[0].toLowerCase()+'@private.example',access});
 portalSessionFixture(db,env,{id,status,access,cookie:token(id[0]),...registration});
}
account(creator,'approved','full');account(reader,'approved','read_only');account(none,'approved','none');account(pending,'pending','none');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGMUmhTAwMDAxMDAwMDAAAALXAD4Bv47zwAAAABJRU5ErkJggg==','base64');
const webp=Buffer.from('UklGRjgAAABXRUJQVlA4ICwAAABwAQCdASoCAAIAAUAmJaACdAFAAAD+7gpmDZIpuR/9ZX//zK//+ZX+7sAAAA==','base64');
const testProfile=readFileSync(new URL('../../portal/tests/test-profile.mjs',import.meta.url),'utf8');
const jpg=Buffer.from(/"JPEG":"([^"]+)"/.exec(testProfile)[1],'base64'),progressive=Buffer.from(/"PROGRESSIVE":"([^"]+)"/.exec(testProfile)[1],'base64');
const mime='image/png';
db.prepare('INSERT INTO portal_key_account_profiles(account_id,username,avatar_mime,avatar_bytes,updated) VALUES(?,?,?,?,?)').run(creator,'Initial',mime,png,now);
// Real SQL trigger: same second username only, no-op, replacement, removal.
const versions=()=>db.prepare('SELECT profile_revision,avatar_revision FROM portal_key_account_profiles WHERE account_id=?').get(creator);
assert.deepEqual({...versions()},{profile_revision:1,avatar_revision:1});
db.prepare('UPDATE portal_key_account_profiles SET username=?,updated=? WHERE account_id=?').run('Current',now,creator);
assert.deepEqual({...versions()},{profile_revision:2,avatar_revision:1});
db.prepare('UPDATE portal_key_account_profiles SET username=?,updated=? WHERE account_id=?').run('Current',now,creator);
assert.deepEqual({...versions()},{profile_revision:2,avatar_revision:1});
db.prepare('UPDATE portal_key_account_profiles SET avatar_mime=?,avatar_bytes=?,updated=? WHERE account_id=?').run('image/webp',webp,now,creator);
assert.deepEqual({...versions()},{profile_revision:3,avatar_revision:2});
db.prepare('UPDATE portal_key_account_profiles SET avatar_mime=?,avatar_bytes=?,updated=? WHERE account_id=?').run(mime,png,now,creator);
assert.deepEqual({...versions()},{profile_revision:4,avatar_revision:3});
for(const [type,image] of [[mime,png],['image/jpeg',jpg],['image/jpeg',progressive],['image/webp',webp]]){
 assert(validAvatar(type,image));assert(validAvatar(type,sharedAvatarBytes(type,image)),'metadata stripping remains valid '+type)
}
const priv=Buffer.from('private@example.test');
// PNG ancillary text is structurally valid but must not be exported.
const crc=bytes=>{let c=0xffffffff;for(const x of bytes){c^=x;for(let i=0;i<8;i++)c=c&1?0xedb88320^(c>>>1):c>>>1}return (c^0xffffffff)>>>0};
const pngText=Buffer.concat([Buffer.from('tEXtComment\0'),priv]),pn=Buffer.alloc(4+pngText.length+4);pn.writeUInt32BE(pngText.length-4);pngText.copy(pn,4);pn.writeUInt32BE(crc(pngText),pn.length-4);
const metaPng=Buffer.concat([png.subarray(0,png.length-12),pn,png.subarray(png.length-12)]);
assert(validAvatar(mime,metaPng));assert(!Buffer.from(sharedAvatarBytes(mime,metaPng)).includes(priv));
const app=Buffer.concat([Buffer.from([255,225,0,priv.length+2]),priv]);
const metaJpeg=Buffer.concat([jpg.subarray(0,2),app,jpg.subarray(2)]);
assert(validAvatar('image/jpeg',metaJpeg));assert(!Buffer.from(sharedAvatarBytes('image/jpeg',metaJpeg)).includes(priv));
const webMeta=Buffer.concat([webp,Buffer.from('EXIF'),Buffer.from([priv.length,0,0,0]),priv,Buffer.alloc(priv.length%2)]);
webMeta.writeUInt32LE(webMeta.length-8,4);assert(validAvatar('image/webp',webMeta));assert(!Buffer.from(sharedAvatarBytes('image/webp',webMeta)).includes(priv));
// Actual canonical GraphQL mock, accepted repository identity, pinned trees,
// current instance plus genesis digest. No provider traffic.
const canonical=v=>v===null||typeof v==='string'||typeof v==='boolean'||Number.isSafeInteger(v)?JSON.stringify(v):Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
const hash=(s,alg='sha256')=>createHash(alg).update(s).digest('hex');
const repo={nameWithOwner:'pidailey/workflow',databaseId:1510420184,owner:{databaseId:316597086}};
const input=p=>({action:'create',confirmed:true,expected_revision:0,public_safe:true,objective:'Public fixture',inputs:Object.fromEntries(catalog.pipelines.find(x=>x.id===p).inputFields.filter(f=>f.required).map(f=>[f.id,f.type==='url'?'https://example.test':'Public input'])),quote:'Owner approved'});
const marker='1'.repeat(32),legacy=(await pipelineTransition(null,'research','legacy',input('research'))).state;
const original=(await pipelineTransition(null,'research','current',input('research'),marker)).state;
let state=original,head='a'.repeat(40),details=0,heads=0,extraList=[];
const blob=t=>t===undefined?null:{oid:hash('blob '+Buffer.byteLength(t)+'\0'+t,'sha1'),text:t,byteSize:Buffer.byteLength(t),isBinary:false,isTruncated:false};
const responder=async(_u,req)=>{const {operationName:o,variables:v}=JSON.parse(req.body);
 const r={...repo};
 if(o==='PipelineHead'){heads++;r.ref={target:{oid:head}}}
 else if(o==='PipelineList')r.root={entries:[{name:'research',type:'tree',mode:16384,object:{entries:[{name:'legacy',type:'tree',mode:16384},{name:'current',type:'tree',mode:16384},...extraList.map(name=>({name,type:'tree',mode:16384}))]}}]};
 else if(o==='PipelineDetail'){details++;assert(v.state.startsWith(head+':'));const t=v.state.includes('/legacy/')?legacy:v.state.includes('/current/')?state:null;const b=t?blob(canonical(t)+'\n'):null;r.state=b;r.runTree=b?{entries:[{name:'state.json',type:'blob',mode:33188,object:{oid:b.oid}}]}:null}
 else throw Error(o);return Response.json({data:{repository:r}})
};
const member=await resolveCurrentCreatorMember(env,'research','current',responder);
assert.deepEqual(member,{pipeline:'research',run:'current',creation_instance:marker,state_sha256:hash(canonical(original)+'\n')});
const schemaInfo=db.prepare('PRAGMA table_info(portal_run_creators)').all();
// Values only for exact private ledger schema; no account id in Git fixture.
const cols=['pipeline','run','creation_instance','actor_kind','account_id','base_head','state_sha256','creation_commit','status','created','verified'];
const vals=[member.pipeline,member.run,marker,'portal',creator,'b'.repeat(40),member.state_sha256,null,'pending',now,null];
assert(cols.every(c=>schemaInfo.some(f=>f.name===c)));
db.prepare('INSERT INTO portal_run_creators('+cols.join(',')+') VALUES('+cols.map(()=>'?').join(',')+')').run(...vals);
assert.equal(await projectRunCreator(binding,member),null,'Pending creation receipt never projects author');
db.prepare("UPDATE portal_run_creators SET status='verified',creation_commit=?,verified=? WHERE pipeline=? AND run=? AND creation_instance=?").run('c'.repeat(40),now,member.pipeline,member.run,marker);
const path='/api/run-creator/research/current/'+marker+'/avatar',url=path+'?v=3';
const projection=await projectRunCreator(binding,member);
assert.deepEqual(projection,{kind:'portal',username:'Current',avatar_url:url,profile_revision:4});
assert(!JSON.stringify(projection).includes(creator)&&!JSON.stringify(projection).includes('@private.example'));
assert.equal(await projectRunCreator(binding,{...member,creation_instance:'2'.repeat(32)}),null);
assert.equal(await projectRunCreator(binding,{...member,state_sha256:'d'.repeat(64)}),null);
assert((await creatorCandidatePaths(binding)).paths.has('research/current'));
const get=async(p,auth={recheck:async()=>true})=>universalPipelines(env,p,'GET',null,auth,responder);
const before=details,body=await(await get('/api/pipelines')).json();
assert.equal(details-before,1,'Historical run produces no canonical detail fanout');
assert.equal(body.runs.find(x=>x.run==='legacy').creator,null);
assert.deepEqual(body.runs.find(x=>x.run==='current').creator,projection);
assert.equal(body.creator_metadata_partial,undefined);
assert.deepEqual((await(await get('/api/pipelines/research/current')).json()).creator,projection);
// The private candidate fanout remains bounded. Provider detail failure or an
// omitted candidate is explicitly not verified, never silently known-unknown.
extraList=Array.from({length:13},(_,i)=>'extra-'+i);
const boundedDB={prepare:sql=>sql.startsWith('SELECT DISTINCT pipeline,run')?{all:async()=>({results:[{pipeline:'research',run:'current'},...extraList.map(run=>({pipeline:'research',run}))]})}:binding.prepare(sql)};
const beforeBound=details,partial=await (await universalPipelines({...env,WORKFLOW_DB:boundedDB},'/api/pipelines','GET',null,{recheck:async()=>true},responder)).json();
assert.equal(details-beforeBound,12);assert.equal(partial.creator_metadata_partial,true);assert.equal(Object.hasOwn(partial.runs.find(x=>x.run==='extra-12'),'creator'),false);
extraList=[];
assert.equal(readFileSync(new URL('../worker/profile-image.js',import.meta.url),'utf8'),readFileSync(new URL('../../portal/worker/profile-image.js',import.meta.url),'utf8'),'Flat Worker image validator copies must remain identical');

assert.equal((await get('/api/pipelines',{recheck:async()=>false})).status,403);
state=(await pipelineTransition(original,'research','current',{action:'assign',confirmed:true,expected_revision:1,changes:[{step:original.definition.stages[0].id,agent:'ChatGPT'}]})).state;
assert.deepEqual(await resolveCurrentCreatorMember(env,'research','current',responder),member,'Later valid revisions retain original genesis binding');
const scope=creatorAvatarScope(path,'?v=3');assert(scope);
assert.equal(creatorAvatarScope(path,'?v=03'),null);assert.equal(creatorAvatarScope(path,'?v=3&x=1'),null);
assert.equal(creatorAvatarScope(path.replace(marker,creator),'?v=3'),null);
assert.equal((await creatorRunAvatar(env,{...scope,creation_instance:'2'.repeat(32)},async()=>true,responder)).status,404);
assert.equal((await creatorRunAvatar(env,scope,async()=>false,responder)).status,403);
const image=creatorAvatarResponse(await creatorRunAvatar(env,scope,async()=>true,responder));
assert.equal(image.status,200);assert.equal(image.headers.get('cache-control'),'private, no-store');assert.equal(image.headers.get('cross-origin-resource-policy'),'same-origin');assert.deepEqual(Buffer.from(await image.arrayBuffer()),png);
let checks=0;assert.equal((await creatorRunAvatar(env,scope,async()=>++checks===1,responder)).status,403);
afterRead=sql=>{if(sql.includes('END AS avatar_bytes')){afterRead=null;db.prepare('UPDATE portal_key_account_profiles SET avatar_mime=NULL,avatar_bytes=NULL,updated=? WHERE account_id=?').run(now,creator)}};
assert.equal((await creatorRunAvatar(env,scope,async()=>true,responder)).status,404);
assert.deepEqual(await projectRunCreator(binding,member),{kind:'portal',username:'Current',avatar_url:null,profile_revision:5});
assert.deepEqual({...versions()},{profile_revision:5,avatar_revision:4});
db.prepare('UPDATE portal_key_account_profiles SET avatar_mime=?,avatar_bytes=?,updated=? WHERE account_id=?').run(mime,png,now,creator);
const newScope={...scope,version:5};
assert.equal((await creatorRunAvatar(env,scope,async()=>true,responder)).status,404,'Stale photo version denied');
state={...state,creation_instance:'2'.repeat(32)};
assert.equal((await creatorRunAvatar(env,newScope,async()=>true,responder)).status,404,'Same-name replacement never inherits creator');
state={...original,objective:'Changed genesis'};
assert.equal((await creatorRunAvatar(env,newScope,async()=>true,responder)).status,404,'Marker reuse with different genesis denied');
state=original;
db.prepare("UPDATE portal_key_accounts SET status='revoked',revision=revision+1 WHERE id=?").run(creator);
assert.equal(await projectRunCreator(binding,member),null);assert.equal((await creatorRunAvatar(env,newScope,async()=>true,responder)).status,404);
db.prepare("UPDATE portal_key_accounts SET status='approved',access='full',revision=revision+1 WHERE id=?").run(creator);
// Portal actual entry point and actual named Console service-binding class.
// Canonical provider fetch only mocked; no public access to bytes.
const oldFetch=globalThis.fetch;globalThis.fetch=responder;
const service=new WorkflowSharedRuns({},env);
env.CONSOLE_SHARED=service;
assert.equal((await service.creatorAvatar(path,'?v=5',{id:reader,revision:1,sessionHash:'0'.repeat(64)})).status,403);
assert.equal((await service.creatorAvatar(path,'?v=5',{id:none,revision:1,sessionHash:sessionHash(env,token('N'))})).status,403);
assert.equal((await service.creatorAvatar(path,'?v=5',{id:reader,revision:1,sessionHash:sessionHash(env,token('R'))})).status,200);
const call=(sess,p=path+'?v=5')=>portal.fetch(new Request(origin+p,{headers:sess?{cookie:sess}:{}}),env);
assert.equal((await call(null,path+'?v=5')).status,401);assert.equal((await call(cookie('P'),path+'?v=5')).status,403);assert.equal((await call(cookie('N'),path+'?v=5')).status,403);
assert.equal((await call(cookie('R'),path+'?v=5')).status,200);
// Account profile is independent of run Git state and its revision alone
// invalidates creator metadata; photo URL remains stable on name-only change.
const renameBefore=await projectRunCreator(binding,member);
const update=db.prepare('UPDATE portal_key_account_profiles SET username=?,updated=? WHERE account_id=?').run('Newest',now,creator);
assert.equal(Number(update.changes),1);
const renameAfter=await projectRunCreator(binding,member);
assert.equal(renameAfter.username,'Newest');assert.equal(renameAfter.avatar_url,renameBefore.avatar_url);assert.equal(renameAfter.profile_revision,renameBefore.profile_revision+1);

// Real modern creation receipt (not obsolete portal_run_creators) across native routes and generic.
const acct=db.prepare('SELECT owner_ref,drive_profile FROM portal_key_accounts WHERE id=?').get(creator),modernHead='e'.repeat(40),oldHead='f'.repeat(40),genHead='d'.repeat(40),modern=new Map();
const modernFetch=async(_u,req)=>{const {operationName:o,variables:v}=JSON.parse(req.body);const r={...repo};
 if(o==='LifecycleHead')r.ref={target:{oid:modernHead}};
 else if(o==='LifecycleFile'){const path=v.path.split(':').slice(1).join(':');r.item=blob(readFileSync(new URL('../../'+path,import.meta.url),'utf8'))}
 else if(o==='LifecycleList'){const entry=name=>({name,mode:16384,type:'tree'});r.nativeRoot={oid:modernHead,entries:[...modern.values()].filter(x=>x.pipeline==='video').map(x=>entry(x.run))};r.genericRoot={oid:modernHead,entries:[{...entry('research'),object:{oid:modernHead,entries:[...modern.values()].filter(x=>x.pipeline==='research').map(x=>entry(x.run))}}]};}
 else if(o==='LifecycleDetail'||o==='LifecycleDetails'){const prefixes=o==='LifecycleDetail'?['']:Object.keys(v).filter(k=>k.endsWith('tree')).map(k=>k.slice(0,-4));for(const p of prefixes){const base=v[p+'tree'].split(':')[1],x=modern.get(base);if(!x){r[p+'tree']=r[p+'state']=null;if(v[p+'arts'])r[p+'arts']=null}else{r[p+'state']=blob(v[p+'tree'].startsWith(genHead+':')?x.gen:x.state);const entries=[{name:'state.json',mode:33188,type:'blob',object:{oid:r[p+'state'].oid}}];if(v[p+'arts']){r[p+'arts']=blob(x.arts);entries.push({name:'artifacts.json',mode:33188,type:'blob',object:{oid:r[p+'arts'].oid}})}r[p+'tree']={oid:modernHead,entries}}}}
 else throw Error(o);return Response.json({data:{repository:r}})};
const addModern=(pipeline,run,ci,gen,state,arts=null)=>{const base=pipeline==='video'?'runs/'+run:'pipeline-runs/'+pipeline+'/'+run;modern.set(base,{pipeline,run,ci,gen,state,arts});db.prepare('INSERT INTO run_ownership(pipeline,run,creation_instance,creator_id,drive_profile,base_head,state_sha256,created) VALUES(?,?,?,?,?,?,?,?)').run(pipeline,run,ci,acct.owner_ref,acct.drive_profile,oldHead,hash(gen),now);db.prepare("UPDATE run_ownership SET status='verified',creation_commit=?,verified=? WHERE pipeline=? AND run=? AND creation_instance=?").run(genHead,now,pipeline,run,ci);};
let serial=0;for(const [run,format,topic,reference] of [['Short_1','short','Original',undefined],['Video_1','video','Original',undefined],['Video_Ref','video','', 'https://youtu.be/ABCDEFGHIJK'],['Clip_1','clip','Clip',undefined]]){
 const ci=(++serial).toString(16).padStart(32,'0'),q=await nativeGenesis(env,modernFetch,modernHead,{format,run,topic,brief:'Public synthetic',quote:'Create video/'+run,...(reference?{reference}:{})},ci),gen=q.files['state.json'];
 const changed=parseNative(gen);changed.revision=2;const clean=Object.fromEntries(Object.entries(changed).filter(([k])=>k!=='revision_log'));changed.revision_log.push({revision:2,action:'test',at:new Date().toISOString(),state_sha256:hash(nativeCanonical(clean)),artifacts_sha256:hash(nativeCanonical(parseNative(q.files['artifacts.json'])))});
 addModern('video',run,ci,gen,nativeCanonical(changed)+'\n',q.files['artifacts.json']);
}
const gc='e'.repeat(32),gs=(await pipelineTransition(null,'research','modern',input('research'),gc)).state,gt=canonical(gs)+'\n';addModern('research','modern',gc,gt,gt);
const modernList=await(await runLifecycle(env,'GET',null,{actor:async()=>({profile:null,access:'read_only'})},modernFetch)).json();assert.equal(modernList.runs.length,5);
for(const row of modernList.runs){const c=row.creator,expected=modern.get(row.pipeline==='video'?'runs/'+row.run:'pipeline-runs/'+row.pipeline+'/'+row.run);assert.equal(c.kind,'portal');assert.equal(c.username,'Newest');assert(c.avatar_url.includes('/'+row.run+'/'+expected.ci+'/avatar?v='));assert(!JSON.stringify(c).includes(creator)&&!JSON.stringify(c).includes('@private.example'));const u=new URL(c.avatar_url,origin),scope=creatorAvatarScope(u.pathname,u.search);assert(scope);const result=await lifecycleAvatar(env,scope,async()=>true,modernFetch);assert.equal(result.status,200);assert.deepEqual(Buffer.from(result.bytes),png);assert.equal((await lifecycleAvatar(env,scope,async()=>false,modernFetch)).status,403);assert.equal((await lifecycleAvatar(env,{...scope,creation_instance:'9'.repeat(32)},async()=>true,modernFetch)).status,404);}
db.prepare("INSERT INTO portal_server_profiles(account_id,storage_identity,folder_id,username,profile_revision,avatar_revision,manifest_id,manifest_sha256,manifest_size,avatar_id,avatar_sha256,avatar_size,avatar_mime,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(creator,'f'.repeat(64),'folder-central','Migrated',7,6,'manifest-central','a'.repeat(64),8,'avatar-central',hash(png),png.length,mime,now); const migrated=await(await runLifecycle(env,'GET',null,{actor:async()=>({profile:null,access:'read_only'})},modernFetch)).json(); assert(migrated.runs.every(x=>x.creator.username==='Migrated'&&x.creator.avatar_url.endsWith('?v=6'))); db.prepare('DELETE FROM portal_server_profiles WHERE account_id=?').run(creator);
const revokedURL=new URL(modernList.runs[0].creator.avatar_url,origin),revokedScope=creatorAvatarScope(revokedURL.pathname,revokedURL.search);db.prepare("UPDATE portal_key_accounts SET status='revoked',revision=revision+1 WHERE id=?").run(creator);assert.equal((await lifecycleAvatar(env,revokedScope,async()=>true,modernFetch)).status,404);db.prepare("UPDATE portal_key_accounts SET status='approved',access='full',revision=revision+1 WHERE id=?").run(creator);
const rpc=service.creatorAvatar.bind(service);
env.CONSOLE_SHARED.creatorAvatar=async(...args)=>{const r=await rpc(...args);db.prepare("UPDATE portal_key_accounts SET access='none',revision=revision+1 WHERE id=?").run(reader);return r};
assert.equal((await call(cookie('R'),path+'?v=5')).status,403,'Late role change no image bytes');
// Actual Console public entry point: same owner and verified Drive role
// authorization path as its existing canonical workflow reads.
const ownerToken=Buffer.alloc(32,51).toString('base64url'),ownerId=hash(ownerToken),ownerCookie='__Host-pidailey_key='+ownerToken,consoleOrigin='https://console.pidailey.workers.dev';
consoleRaw.prepare('INSERT INTO owner_sessions(id,expires) VALUES(?,?)').run(ownerId,now+86400);
const completeEnv={...env,DB};
const con=(sess,p=path+'?v=5',opts={})=>consoleWorker.fetch(new Request(consoleOrigin+p,{method:opts.method||'GET',headers:{...(sess?{cookie:sess}:{}),...opts.headers},...(opts.body?{body:opts.body}:{})}),completeEnv);
assert.equal((await con(null)).status,401);
assert.equal((await con(ownerCookie)).status,200);
assert.equal((await con(ownerCookie,path+'?v=5&other=x')).status,404);
assert.notEqual((await con(ownerCookie,path+'?v=5',{method:'POST',headers:{origin:consoleOrigin}})).status,200);
const drives=[{id:'googledrive_fixture_a',email:'a@example.test',label:'Fixture A'},{id:'googledrive_fixture_b',email:'b@example.test',label:'Fixture B'}];
await applyRoster(DB,{roster:drives,drives:[]});
const proof=Buffer.alloc(32,3).toString('base64url'),verifier=hash(proof);
for(const profile of drives)consoleRaw.prepare('INSERT INTO drive_access_keys VALUES(?,?,?,?,?,?)').run(profile.id,profile.email,verifier,'folder-'+profile.id,'key-'+profile.id,'generation-'+profile.id);
const login=async profile=>{const r=await con(null,'/auth/drive-unlock',{method:'POST',headers:{origin:consoleOrigin,'content-type':'application/json'},body:JSON.stringify({email:profile.email,proof})});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0]};
const readCookie=await login(drives[0]),noneCookie=await login(drives[1]);
consoleRaw.prepare("INSERT INTO monitor_permissions(profile,email,mode,updated) VALUES(?,?,?,?)").run(drives[0].id,drives[0].email,'read_only',new Date().toISOString());
assert.equal((await con(readCookie)).status,200);
assert.equal((await con(noneCookie)).status,403);
assert.equal((await con(ownerCookie,path+'?v=5',{headers:{origin:'https://else.example.test'}})).status,401);
// Exercise the shared avatar limit through the actual Console route. A valid
// PNG with a large ancillary comment has an exact byte length; privacy
// stripping still removes every comment byte before the private response.
const boundaryPNG=size=>{
 const payload=Buffer.concat([Buffer.from('Comment\0'),Buffer.alloc(size-png.length-12-8,65)]);
 const chunk=Buffer.alloc(payload.length+12);chunk.writeUInt32BE(payload.length);chunk.write('tEXt',4);payload.copy(chunk,8);chunk.writeUInt32BE(crc(chunk.subarray(4,chunk.length-4)),chunk.length-4);
 const result=Buffer.concat([png.subarray(0,png.length-12),chunk,png.subarray(png.length-12)]);
 assert.equal(result.length,size);return result
};
const exactLimit=1024*1024,atLimit=boundaryPNG(exactLimit),overLimit=boundaryPNG(exactLimit+1);
assert(validAvatar(mime,atLimit),'Exact 1 MiB profile is accepted');
assert(!validAvatar(mime,overLimit),'1 MiB + 1 byte is rejected');
db.prepare('UPDATE portal_key_account_profiles SET avatar_bytes=?,updated=? WHERE account_id=?').run(atLimit,now,creator);
const atVersion=versions().avatar_revision,atPath=path+'?v='+atVersion;
assert.equal((await con(ownerCookie,path+'?v=5')).status,404,'Old photo revision no longer served');
assert.equal((await con(null,atPath)).status,401);
assert.equal((await con(noneCookie,atPath)).status,403);
const atResponse=await con(readCookie,atPath);
assert.equal(atResponse.status,200);assert.equal(atResponse.headers.get('cache-control'),'private, no-store');assert.equal(atResponse.headers.get('cross-origin-resource-policy'),'same-origin');
assert.deepEqual(Buffer.from(await atResponse.arrayBuffer()),png,'Large metadata is removed before private sharing');
// The migration itself must reject a one-byte-over-limit update without
// changing the authorized photo version. Test-only corrupt-row simulation
// then verifies defense in depth at the actual private Console read route.
assert.throws(()=>db.prepare('UPDATE portal_key_account_profiles SET avatar_bytes=?,updated=? WHERE account_id=?').run(overLimit,now,creator),/CHECK constraint failed/);
assert.equal(versions().avatar_revision,atVersion);
db.exec('PRAGMA ignore_check_constraints=ON');
try{db.prepare('UPDATE portal_key_account_profiles SET avatar_bytes=?,updated=? WHERE account_id=?').run(overLimit,now,creator)}finally{db.exec('PRAGMA ignore_check_constraints=OFF')}
assert.equal((await con(ownerCookie,path+'?v='+versions().avatar_revision)).status,404,'Oversized stored image fails closed');

globalThis.fetch=oldFetch;
console.log('Run creator: private SQL profile revisions, validated genesis/list/detail, photo metadata, exact instance, stale profile/source, revoke, Portal viewer races and no PII PASS.');
