import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {crc32,deflateSync} from 'node:zlib';
const env={SERVER_DRIVE_COMPOSIO_API_KEY:'synthetic-storage-key-only',SERVER_DRIVE_COMPOSIO_USER_ID:'server',SERVER_DRIVE_COMPOSIO_PROJECT_ID:'pr_test',SERVER_DRIVE_COMPOSIO_AUTH_CONFIG_ID:'ac_test',SERVER_DRIVE_COMPOSIO_CONNECTION_ID:'ca_test',SERVER_DRIVE_OWNER_PERMISSION_ID:'owner',SERVER_DRIVE_ROOT_ID:'top',SERVER_DRIVE_RUN_ROOT_ID:'runs',SERVER_DRIVE_USER_ASSETS_ROOT_ID:'assets',SERVER_DRIVE_TEMP_ROOT_ID:'temps'};
const FOLDER='application/vnd.google-apps.folder';
const fm=(id,name,parent,description='')=>({id,name,mimeType:FOLDER,parents:[parent],description,ownedByMe:true,shared:false,trashed:false});
const rootMarker=name=>'Pidailey dedicated server storage v1: '+name;
const files=new Map([['root',fm('myroot','root','none')],['top',fm('top','pidailey-server','myroot',rootMarker('pidailey-server'))],['runs',fm('runs','run','top',rootMarker('run'))],['assets',fm('assets','user_assets','top',rootMarker('user_assets'))],['temps',fm('temps','temporary','top',rootMarker('temporary'))]]);
let owner='owner',usage='100',limit='15000000000',extraACL=false,mutations=0,quotaMissing=false,seq=0,stageSeq=0,wrongHash=false,failFolderCreate=false,failObjectPut=false;
const staged=new Map(),contents=new Map();
const hash=(x,k)=>createHash(k).update(x).digest('hex');
const signed=key=>'https://bucket.s3.amazonaws.com/'+key+'?X-Amz-Date='+new Date().toISOString().replace(/[-:]|\.\d{3}/g,'')+'&X-Amz-Expires=900&X-Amz-Signature=fake';
const result=(status,data)=>Response.json({status,data});
let external=0,neon=0;
async function fetcher(url,opts){
 external++;if(new URL(url).hostname.startsWith('api.')&&new URL(url).hostname.endsWith('.neon.tech')){neon++;const items=JSON.parse(JSON.parse(opts.body).params[0]);return Response.json({rows:items.map(v=>[v.kind,v.scope_hash,String(v.generation),v.payload_sha256])})}
 if(new URL(url).hostname==='bucket.s3.amazonaws.com'){const key=new URL(url).pathname.slice(1);assert.equal(opts.headers?.['x-api-key'],undefined);if(opts.method==='PUT'){staged.set(key,new Uint8Array(opts.body));return new Response(null,{status:200});}return new Response(contents.get(key.split('/').at(-1)));}
 assert.equal(new URL(url).hostname,'backend.composio.dev');assert.equal(opts.headers['x-api-key'],env.SERVER_DRIVE_COMPOSIO_API_KEY);
 if(url.includes('connected_accounts'))return Response.json({items:[{id:'ca_test',user_id:'server',toolkit:{slug:'googledrive'},auth_config:{id:'ac_test'},account_type:'PRIVATE',status:'ACTIVE'}]});
 if(url.includes('/files/upload/request')){const b=JSON.parse(opts.body);assert.equal(b.tool_slug,'GOOGLEDRIVE_RESUMABLE_UPLOAD');assert.match(b.md5,/^[a-f0-9]{32}$/);const key='stage/'+(++stageSeq);return Response.json({key,type:'new',metadata:{storage_backend:'s3'},new_presigned_url:signed(key)});}
 if(url.endsWith('/GOOGLEDRIVE_RESUMABLE_UPLOAD')){const b=JSON.parse(opts.body);assert.equal(b.connected_account_id,'ca_test');const x=b.arguments.metadata,bytes=staged.get(b.arguments.file_to_upload.s3key);assert.ok(bytes);if(failObjectPut){failObjectPut=false;return Response.json({successful:false,error:'synthetic timeout before creation'},{status:503})}mutations++;files.set(x.id,{...fm(x.id,x.name,x.parents[0],x.description),mimeType:x.mimeType,size:String(bytes.length),sha256Checksum:wrongHash?'0'.repeat(64):hash(bytes,'sha256'),md5Checksum:hash(bytes,'md5')});contents.set(x.id,bytes);return Response.json({successful:true,data:{id:x.id}});}
 const b=JSON.parse(opts.body);assert.equal(b.connected_account_id,'ca_test');assert.equal(b.user_id,'server');const u=new URL(b.endpoint);assert.equal(u.hostname,'www.googleapis.com');const path=u.pathname;
 if(path.endsWith('/about'))return result(200,{user:{permissionId:owner},storageQuota:{...(quotaMissing?{}:{limit}),usage}});
 if(path.endsWith('/generateIds')){const n=Number(u.searchParams.get('count'));return result(200,{ids:Array.from({length:n},()=>++seq===1?'fresh':'id'+seq)});}
 if(path.endsWith('/permissions')){const f=files.get(path.split('/').at(-2));if(b.method==='POST'){assert.deepEqual(b.body,{type:'anyone',role:'reader',allowFileDiscovery:false});f.shared=true;return result(200,{id:'public'});}return result(200,{permissions:[{id:'owner',type:'user',role:'owner'},...(extraACL?[{id:'public',type:'anyone',role:'reader'}]:f?.shared?[{id:'public',type:'anyone',role:'reader',allowFileDiscovery:false}]:[])]});}
 if(path==='/drive/v3/files'&&b.method==='GET'){const query=u.searchParams.get('q');return result(200,{files:[...files.values()].filter(x=>query.includes("'"+x.parents[0]+"' in parents")&&query.includes("name = '"+x.name+"'")&&!x.trashed)});}
 if(path==='/drive/v3/files'&&b.method==='POST'){if(failFolderCreate){failFolderCreate=false;return result(503,{error:{code:503}})}mutations++;const x=b.body;if(files.has(x.id))return result(409,{error:{code:409}});files.set(x.id,fm(x.id,x.name,x.parents[0],x.description));return result(200,{id:x.id});}
 const id=path.split('/').at(-1),f=files.get(id);if(!f)return result(404,{error:{code:404}});
 if(u.searchParams.get('alt')==='media')return Response.json({status:200,binary_data:{size:contents.get(id).length,url:signed('download/'+id)}});
 if(b.method==='PATCH'){mutations++;assert.deepEqual(b.body,{trashed:true});f.trashed=true;return result(200,{id,trashed:true});}return result(200,f);
}

import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {profile as profileRoute,avatar as avatarRoute} from '../worker/profile.js';
import {sessionHash} from '../worker/auth.js';
const raw=new DatabaseSync(':memory:'); raw.exec('PRAGMA foreign_keys=ON');
for(const f of ['0010_key_auth.sql','0016_profile_avatar_limit.sql','0019_server_profiles.sql','0021_pointer_outbox.sql','0022_profile_continuations.sql'])raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
let queries=0,services=0,afterQuery=null;
const db={prepare(sql){const make=(params=[])=>({bind:(...p)=>make(p),first:async()=>{queries++;const r=raw.prepare(sql).get(...params)??null;if(afterQuery)afterQuery(sql);return r},all:async()=>{queries++;return {results:raw.prepare(sql).all(...params)}},run:async()=>{queries++;return {meta:{changes:Number(raw.prepare(sql).run(...params).changes)}}}});return make()}};
const now=()=>Math.floor(Date.now()/1000),origin='https://workflow.example.test';
Object.assign(env,{WORKFLOW_DB:db,WORKFLOW_ORIGIN:origin,WORKFLOW_AUTH_SECRET:'a3'.repeat(32),SERVER_DRIVE_PROFILE_STORAGE_ENABLED:'true',NEON_POINTERS_ENABLED:'true',NEON_POINTER_DATABASE_URL:'postgresql://pidailey_pointer_writer:fixture-only@ep-fixture-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require',NEON_POINTER_EXPECTED_HOST:'ep-fixture-pooler.us-east-2.aws.neon.tech',NEON_POINTER_DB_NAME:'neondb',NEON_POINTER_DB_ROLE:'pidailey_pointer_writer',CONSOLE_SHARED:{workflowKeyGrant:async b=>{services++;return {...b,ownerRef:hash(b.profile,'sha256'),access:'full'}}}});
function account(char){
 const id=char.repeat(22),token=char.repeat(43),drive='googledrive_'+id;
 raw.prepare("INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) VALUES(?,?,?,?,?,?,1,?,?)").run(id,char.toLowerCase()+'@example.test',drive,hash(drive,'sha256'),'approved','full',now(),now());
 raw.prepare("INSERT INTO portal_key_sessions(id,account_id,key_created,expires,created) VALUES(?,?,?,?,?)").run(sessionHash(env,token),id,'fixture-key',now()+3600,now());
 return {id,cookie:'__Host-pidailey_workflow='+token}
}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGMUmhTAwMDAxMDAwMDAAAALXAD4Bv47zwAAAABJRU5ErkJggg==','base64');
const a=account('A'),b=account('B'),c=account('C');
raw.prepare('INSERT INTO portal_key_account_profiles(account_id,username,avatar_mime,avatar_bytes,updated) VALUES(?,?,?,?,?)').run(b.id,'Legacy','image/png',png,now());
globalThis.fetch=fetcher;
const request=(who,path,method,body,mime,continuation)=>new Request(origin+path,{method,headers:{cookie:who.cookie,...(method!=='GET'?{origin}:{}),...(mime?{'content-type':mime}:{}),...(continuation?{'x-pidailey-profile-continuation':continuation}:{})},...(body?{body}:{})});

async function measure(label,fn){
 const stats=[];let continuation=null;
 for(let i=0;i<15;i++){
  queries=services=external=neon=0;const res=await fn(continuation);
  const body=res.headers.get('content-type')?.includes('json')?await res.json():null;
  stats.push({status:res.status,queries,services,external,neon});
  assert(external<=40,label+' exceeds external budget');assert(services<16,label+' exceeds service budget');
  if(res.status===202){assert.match(body.continuation,/^[a-f0-9]{64}$/);continuation=body.continuation;continue}
  assert.equal(res.status,200,JSON.stringify(body));console.log(JSON.stringify({label,phases:stats.length,maxExternal:Math.max(...stats.map(x=>x.external)),maxServices:Math.max(...stats.map(x=>x.services)),maxQueries:Math.max(...stats.map(x=>x.queries))}));return;
 }
 throw Error('Too many phases');
}
const setName=(who,name,t)=>profileRoute(request(who,'/api/profile','POST',JSON.stringify({username:name}),'application/json',t),env);
const setPhoto=(who,t,image=png)=>avatarRoute(request(who,'/api/profile/avatar','POST',image,'image/png',t),env);
// Real RGB PNG close to the byte limit (not merely extra metadata).
// A stored-block zlib stream is deterministic and includes valid filter bytes.
const pngChunk=(kind,body)=>{
 const out=Buffer.alloc(body.length+12);out.writeUInt32BE(body.length);out.write(kind,4);body.copy(out,8);
 out.writeUInt32BE(crc32(out.subarray(4,-4)),out.length-4);return out
};
const edge=576,header=Buffer.alloc(13);header.writeUInt32BE(edge);header.writeUInt32BE(edge,4);header[8]=8;header[9]=2;
const pixels=Buffer.alloc((edge*3+1)*edge);
for(let i=0;i<edge;i++)for(let j=1;j<=edge*3;j++)pixels[i*(edge*3+1)+j]=(i*17+j*31)&255;
const nearCap=Buffer.concat([png.subarray(0,8),pngChunk('IHDR',header),pngChunk('IDAT',deflateSync(pixels,{level:0})),pngChunk('IEND',Buffer.alloc(0))]);
assert(nearCap.length>950000&&nearCap.length<=1048576);

await measure('fresh username',t=>setName(a,'InitialUser',t));
await measure('existing username change',t=>setName(a,'UpdatedUser',t));
await measure('unchanged username',t=>setName(a,'UpdatedUser',t));
await measure('first avatar existing profile',t=>setPhoto(a,t));
await measure('existing avatar read',()=>avatarRoute(request(a,'/api/profile/avatar','GET'),env));
await measure('fresh avatar+manifest near-cap PNG',t=>setPhoto(c,t,nearCap));
const nearCapRead=await avatarRoute(request(c,'/api/profile/avatar','GET'),env);
assert.equal(nearCapRead.status,200);assert.equal(nearCapRead.headers.get('content-type'),'image/png');
assert.deepEqual(Buffer.from(await nearCapRead.arrayBuffer()),nearCap);

await measure('legacy avatar+manifest migration',t=>setName(b,'MigratedUser',t));
await measure('clear avatar',t=>avatarRoute(request(a,'/api/profile/avatar','DELETE',null,null,t),env));

// The one-use continuation is account-, session-, intent-, and revision-bound.
const d=account('D'),e=account('E');
const first=await setName(d,'BoundUser');assert.equal(first.status,202);const t1=(await first.json()).continuation;
assert.match(t1,/^[a-f0-9]{64}$/);
assert.notEqual(raw.prepare('SELECT operation_token_hash FROM portal_server_profiles WHERE account_id=?').get(d.id).operation_token_hash,t1);
const before={external,mutations};
assert.equal((await setName(e,'BoundUser',t1)).status,409);
assert.equal(raw.prepare('SELECT account_id FROM portal_server_profiles WHERE account_id=?').get(e.id),undefined);
assert.equal((await setName(d,'OtherUser',t1)).status,409);
assert.equal((await setName(d,'BoundUser','!')).status,400);
const wrongOrigin=new Request(origin+'/api/profile',{method:'POST',headers:{cookie:d.cookie,origin:'https://untrusted.example','content-type':'application/json','x-pidailey-profile-continuation':t1},body:JSON.stringify({username:'BoundUser'})});
assert.equal((await profileRoute(wrongOrigin,env)).status,403);
const otherSession='Z'.repeat(43);raw.prepare('INSERT INTO portal_key_sessions(id,account_id,key_created,expires,created) VALUES(?,?,?,?,?)').run(sessionHash(env,otherSession),d.id,'fixture-key',now()+3600,now());
assert.equal((await setName({id:d.id,cookie:'__Host-pidailey_workflow='+otherSession},'BoundUser',t1)).status,409);
assert.deepEqual({external,mutations},before);
const second=await setName(d,'BoundUser',t1);assert.equal(second.status,202);const t2=(await second.json()).continuation;assert.notEqual(t2,t1);
const after={external,mutations};assert.equal((await setName(d,'BoundUser',t1)).status,409);assert.deepEqual({external,mutations},after);
raw.prepare('UPDATE portal_key_accounts SET revision=revision+1 WHERE id=?').run(d.id);
assert.equal((await setName(d,'BoundUser',t2)).status,409);assert.deepEqual({external,mutations},after);
raw.prepare('UPDATE portal_server_profiles SET operation_expires=? WHERE account_id=?').run(now()-1,d.id);
assert.equal((await setName(d,'BoundUser',t2)).status,409);assert.deepEqual({external,mutations},after);
assert.equal((await profileRoute(request(d,'/api/profile','GET'),env)).status,200);
// Explicit restart only: a new human intent after expiry can recover from the
// exact private journal; no existing committed data was replaced mid-phase.
await measure('explicit restart after expired/revoked revision',t=>setName(d,'BoundUser',t));
assert.equal(raw.prepare('SELECT operation_token_hash FROM portal_server_profiles WHERE account_id=?').get(d.id).operation_token_hash,null);
// Rebinding exact Drive identity between phases (same account/revision/role)
 // must invalidate the old token before any provider operation.
const f=account('F'),bindingStart=await setName(f,'BindingRace');assert.equal(bindingStart.status,202);
const bindingToken=(await bindingStart.json()).continuation,bindingBefore={external,mutations};
const newDrive='googledrive_rebound_fixture';
raw.prepare('UPDATE portal_key_accounts SET drive_profile=?,owner_ref=? WHERE id=?').run(newDrive,hash(newDrive,'sha256'),f.id);
assert.equal((await setName(f,'BindingRace',bindingToken)).status,409);
assert.deepEqual({external,mutations},bindingBefore);
// A key-generation rebind after the atomic attempted flag and before the
// provider invocation must not create an orphan. Keep account role/revision
// unchanged to exercise the central-specific exact identity check.
let t=null;
for(let i=0;i<14;i++){
 const r=await setName(a,'GenerationRace',t);assert.equal(r.status,202);t=(await r.json()).continuation;
 if(raw.prepare('SELECT operation_phase FROM portal_server_profiles WHERE account_id=?').get(a.id).operation_phase==='profile-put')break;
}
assert.equal(raw.prepare('SELECT operation_phase FROM portal_server_profiles WHERE account_id=?').get(a.id).operation_phase,'profile-put');
const beforeRace={external,mutations};afterQuery=sql=>{
 if(sql.startsWith('UPDATE portal_server_profile_objects SET attempted=1')){
  afterQuery=null;raw.prepare('UPDATE portal_key_sessions SET key_created=? WHERE account_id=?').run('rotated-fixture-key',a.id);
 }
};
assert.equal((await setName(a,'GenerationRace',t)).status,403);assert.equal(afterQuery,null);
assert.deepEqual({external,mutations},beforeRace);
assert.equal(raw.prepare('SELECT username FROM portal_server_profiles WHERE account_id=?').get(a.id).username,'UpdatedUser');
// Real provider-route regression: the failed folder write left the exact
// attempted flag set and ID reserved, matching the reported stuck profile.
async function failOperation(fn){
 let t=null;for(let i=0;i<15;i++){const res=await fn(t);if(res.status===503)return;
  assert.equal(res.status,202);t=(await res.json()).continuation}
 throw Error('Expected deliberately unavailable provider phase');
}
const g=account('G');
failFolderCreate=true;await failOperation(t=>setName(g,'RecoveredUser',t));
const stuck=raw.prepare('SELECT * FROM portal_server_profiles WHERE account_id=?').get(g.id);
assert.equal(stuck.folder_attempted,1);assert.equal(stuck.manifest_id,null);assert.equal(stuck.operation_phase,null);
assert(!files.has(stuck.folder_id));
const oldUnusedId='stale-unused-profile-reservation';
raw.prepare("INSERT INTO portal_server_profile_objects(account_id,kind,revision,sha256,size,mime,file_id) VALUES(?,?,?,?,?,?,?)").run(g.id,'profile',1,'1'.repeat(64),128,'application/json',oldUnusedId);
await measure('recover attempted absent folder',t=>setName(g,'RecoveredUser',t));
assert.equal(raw.prepare('SELECT folder_id FROM portal_server_profiles WHERE account_id=?').get(g.id).folder_id,stuck.folder_id);
assert.equal(raw.prepare('SELECT file_id FROM portal_server_profile_objects WHERE file_id=?').get(oldUnusedId),undefined,'superseded unused reservation removed');
failObjectPut=true;await failOperation(t=>setPhoto(g,t));
const unmet=raw.prepare("SELECT * FROM portal_server_profile_objects WHERE account_id=? AND kind='avatar'").get(g.id);
assert.equal(unmet.attempted,1);assert.equal(unmet.verified,0);assert(!files.has(unmet.file_id));
await measure('recover attempted absent avatar',t=>setPhoto(g,t));
assert.equal(raw.prepare('SELECT avatar_id FROM portal_server_profiles WHERE account_id=?').get(g.id).avatar_id,unmet.file_id);
const h=account('H');files.set('existing-user-assets-folder',fm('existing-user-assets-folder',h.id,'assets','Pidailey server user '+h.id));
await measure('adopt exact existing private folder',t=>setName(h,'ExistingFolder',t));
assert.equal(raw.prepare('SELECT folder_id FROM portal_server_profiles WHERE account_id=?').get(h.id).folder_id,'existing-user-assets-folder');
const committedFolder=files.get(stuck.folder_id);files.delete(stuck.folder_id);
const noRecreate=mutations;await failOperation(t=>setName(g,'CannotRecreate',t));
assert.equal(mutations,noRecreate,'never recreate a missing committed profile folder');files.set(stuck.folder_id,committedFolder);
console.log('PASS bounded actual routes, strict per-phase budget, no wrong-token side effect, single-use rotation and exact authenticated continuation.');
