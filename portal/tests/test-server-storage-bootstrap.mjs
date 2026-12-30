// Synthetic SQLite/provider fixtures only. No real Composio or Drive calls.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {bootstrapServerStorage} from '../worker/server-storage-bootstrap.js';
import portal,{ServerStorageBootstrap} from '../worker/index.js';
const schema=readFileSync(new URL('../migrations/0020_server_drive_bootstrap.sql',import.meta.url),'utf8'),folder='application/vnd.google-apps.folder';
const response=(status,data)=>Response.json({status,data});
function fixture(){
 const raw=new DatabaseSync(':memory:');raw.exec(schema);
 const db={prepare(sql){const p=raw.prepare(sql);const statement=args=>({bind(...values){return statement(values)},first:async()=>p.get(...args)??null,run:async()=>({meta:{changes:Number(p.run(...args).changes)}})});return statement([])}};
 const env={WORKFLOW_DB:db,SERVER_DRIVE_BOOTSTRAP_ENABLED:'true',SERVER_DRIVE_COMPOSIO_API_KEY:'synthetic-storage-key-not-real',SERVER_DRIVE_COMPOSIO_USER_ID:'synthetic-user',SERVER_DRIVE_COMPOSIO_AUTH_CONFIG_ID:'ac_exact',SERVER_DRIVE_COMPOSIO_CONNECTION_ID:'ca_exact',SERVER_DRIVE_COMPOSIO_PROJECT_ID:'pr_exact',SERVER_DRIVE_OWNER_PERMISSION_ID:'owner'};
 let stats={calls:0,posts:0,creates:0,generate:0},state={project:'pr_exact',owner:'owner',usage:'100',accounts:1,acl:'private',loseAt:0,hold:null,paginated:false};
 const ids=['reservedRoot','reservedRun','reservedAssets','reservedTemp'],files=new Map(),my={id:'my-root',name:'My Drive',mimeType:folder,ownedByMe:true,shared:false,trashed:false};files.set(my.id,my);
 const fetcher=async(url,opts={})=>{
  stats.calls++;const u=new URL(url);assert.equal(u.origin,'https://backend.composio.dev');assert.equal(opts.headers['x-api-key'],env.SERVER_DRIVE_COMPOSIO_API_KEY);assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');
  if(u.pathname==='/api/v3/connected_accounts'){
   assert.equal(u.searchParams.get('user_ids'),'synthetic-user');assert.equal(u.searchParams.get('auth_config_ids'),'ac_exact');assert.equal(u.searchParams.get('account_type'),'PRIVATE');assert.equal(u.searchParams.get('toolkit_slugs'),'googledrive');
   return Response.json({items:Array.from({length:state.accounts},()=>({id:'ca_exact',user_id:'synthetic-user',auth_config:{id:'ac_exact',project_id:state.project},toolkit:{slug:'googledrive'},status:'ACTIVE',account_type:'PRIVATE'}))});
  }
  assert.equal(u.pathname,'/api/v3.1/tools/execute/proxy');const b=JSON.parse(opts.body);assert.equal(b.connected_account_id,'ca_exact');assert.equal(b.user_id,'synthetic-user');const d=new URL(b.endpoint);assert.equal(d.origin,'https://www.googleapis.com');const path=d.pathname;
  if(path==='/drive/v3/about'){assert.equal(b.method,'GET');const fields=d.searchParams.get('fields');assert(['user(permissionId),storageQuota(limit,usage)','user(emailAddress,permissionId),storageQuota(limit,usage)'].includes(fields));return response(200,{user:{permissionId:state.owner,...(fields.includes('emailAddress')?{emailAddress:'storage-fixture@example.test'}:{})},storageQuota:{limit:'15000000000',usage:state.usage}});}
  if(path.endsWith('/permissions')){assert.equal(b.method,'GET','never shares or alters ACL');return response(200,{permissions:[{id:'owner',type:'user',role:'owner'},...(state.acl==='public'?[{id:'other',type:'anyone',role:'reader'}]:[])]});}
  if(path.endsWith('/generateIds')){assert.equal(b.method,'GET');assert.equal(d.searchParams.get('count'),'4');stats.generate++;if(state.disconnectAfterReserve)state.owner='changed-after-reserve';return response(200,{ids});}
  if(path==='/drive/v3/files'&&b.method==='GET'){
   const q=d.searchParams.get('q'),m=/^'([^']+)' in parents and name = '([^']+)' and trashed = false$/.exec(q);assert(m);
   return response(200,{files:[...files.values()].filter(f=>f.parents?.length===1&&f.parents[0]===m[1]&&f.name===m[2]&&!f.trashed),...(state.paginated?{nextPageToken:'unreviewed'}:{})});
  }
  if(path==='/drive/v3/files'&&b.method==='POST'){
   stats.posts++;const row=raw.prepare('SELECT * FROM server_drive_bootstrap WHERE id=1').get();assert.deepEqual([row.root_id,row.run_id,row.assets_id,row.temp_id],ids,'all IDs persisted before any create');assert(row.lease_token&&row.lease_until>0);
   const v=b.body;assert.deepEqual(Object.keys(v).sort(),['description','id','mimeType','name','parents']);assert(ids.includes(v.id));assert.equal(v.description,'Pidailey dedicated server storage v1: '+v.name);assert.equal(v.mimeType,folder);assert.equal(v.parents.length,1);
   if(state.hold){const pause=state.hold;state.hold=null;await pause()}
   if(files.has(v.id))return response(409,{error:{code:409}});
   files.set(v.id,{...v,ownedByMe:true,shared:false,trashed:false});stats.creates++;
   if(state.loseAt===stats.creates)throw Error('synthetic lost create acknowledgement');return response(201,{id:v.id});
  }
  assert.equal(b.method,'GET','no mutation beyond exact metadata-only create');const id=path.split('/').at(-1),v=id==='root'?my:files.get(id);return v?response(200,v):response(404,{error:{code:404}});
 };
 const run=async()=>{const before=stats.calls,posts=stats.posts;const result=await bootstrapServerStorage(env,fetcher);assert(stats.calls-before<=40,'bounded external requests per invocation');assert(stats.posts-posts<=1,'one missing folder per invocation');return result};
 return {raw,env,files,ids,state,stats,run,fetcher};
}
const finish=async f=>{for(let n=0;n<5;n++){const q=await f.run();if(q.status==='ready')return q;assert.equal(q.status,'pending');assert.equal(q.phase,'continue');assert.deepEqual(Object.values(q.reservedRoots),f.ids);assert(q.verifiedFolders>=1&&q.verifiedFolders<=4)}throw Error('Bootstrap did not finish within bounded phases')};
let f=fixture();try{
 f.env.SERVER_DRIVE_BOOTSTRAP_ENABLED='false';assert.deepEqual(await f.run(),{status:'disabled'});assert.equal(f.stats.calls,0);f.env.SERVER_DRIVE_BOOTSTRAP_ENABLED='true';
 f.env.WORKFLOW_DRIVE_COMPOSIO_API_KEY=f.env.SERVER_DRIVE_COMPOSIO_API_KEY;assert.deepEqual(await f.run(),{status:'pending'});assert.equal(f.stats.calls,0);delete f.env.WORKFLOW_DRIVE_COMPOSIO_API_KEY;
 for(const [key,value,restore] of [['project','pr_other','pr_exact'],['owner','other','owner'],['accounts',2,1],['acl','public','private'],['usage','14900000000','100']]){f.state[key]=value;assert.equal((await f.run()).status,'pending');assert.equal(f.stats.posts,0);assert.equal(f.stats.generate,0);f.state[key]=restore}
 f.env.SERVER_DRIVE_ROOT_ID='existing';assert.equal((await f.run()).status,'pending');assert.equal(f.stats.posts,0);delete f.env.SERVER_DRIVE_ROOT_ID;
 f.state.loseAt=2;const rootPhase=await f.run();assert.equal(rootPhase.phase,'continue');assert.equal(rootPhase.verifiedFolders,1);assert.deepEqual(Object.values(rootPhase.reservedRoots),f.ids);assert.equal(f.stats.creates,1);assert.equal((await f.run()).status,'pending');assert.equal(f.stats.creates,2);assert.equal(f.stats.generate,1);assert.equal(f.raw.prepare('SELECT state FROM server_drive_bootstrap').get().state,'pending');
 const ready=await finish(f);assert.equal(ready.status,'ready');assert.deepEqual(Object.values(ready.roots),f.ids);assert.match(ready.identity,/^[a-f0-9]{64}$/);assert.equal(f.stats.generate,1);assert.equal(f.stats.posts,4);assert.equal(f.stats.creates,4);assert.equal(f.raw.prepare('SELECT state FROM server_drive_bootstrap').get().state,'ready');assert.equal(f.raw.prepare('SELECT lease_token FROM server_drive_bootstrap').get().lease_token,null);
 assert.deepEqual(await f.run(),ready);assert.equal(f.stats.posts,4);assert.equal(f.stats.generate,1);
 const journal=JSON.stringify(f.raw.prepare('SELECT * FROM server_drive_bootstrap').get());for(const v of [f.env.SERVER_DRIVE_COMPOSIO_API_KEY,'synthetic-user','ac_exact','ca_exact','pr_exact'])assert(!journal.includes(v));
 Object.assign(f.env,ready.roots);assert.deepEqual(await f.run(),ready);f.env.SERVER_DRIVE_ROOT_ID='other';assert.equal((await f.run()).status,'conflict');assert.equal(f.stats.posts,4);f.env.SERVER_DRIVE_ROOT_ID=f.ids[0];
 f.files.get(f.ids[2]).shared=true;assert.equal((await f.run()).status,'conflict');assert.equal(f.stats.posts,4);assert.equal(f.raw.prepare('SELECT state FROM server_drive_bootstrap').get().state,'conflict');
}finally{f.raw.close()}
// Unrelated names and incomplete inventories are never adopted/repaired.
for(const paginated of [false,true]){f=fixture();try{f.state.paginated=paginated;f.files.set('other',{id:'other',name:'pidailey-server',mimeType:folder,parents:['my-root'],ownedByMe:true,shared:false,trashed:false,description:'unmanaged'});assert.equal((await f.run()).status,'conflict');assert.equal(f.stats.posts,0);assert.equal(f.stats.generate,0)}finally{f.raw.close()}}
// Fresh identity verification occurs after IDs are durably reserved and before POST.
f=fixture();try{f.state.disconnectAfterReserve=true;assert.equal((await f.run()).status,'pending');assert.equal(f.stats.generate,1);assert.equal(f.stats.posts,0);assert.equal(f.raw.prepare('SELECT root_id FROM server_drive_bootstrap').get().root_id,f.ids[0]);f.state.disconnectAfterReserve=false;f.state.owner='owner';assert.equal((await finish(f)).status,'ready');assert.equal(f.stats.generate,1);assert.equal(f.stats.creates,4)}finally{f.raw.close()}
// Concurrent owner calls must acquire the same singleton lease.
f=fixture();try{
 let release,started;const entered=new Promise(r=>{started=r});f.state.hold=()=>{started();return new Promise(r=>{release=r})};const first=f.run();await entered;assert.equal((await f.run()).status,'pending');assert.equal(f.stats.generate,1);assert.equal(f.stats.posts,1);release();assert.equal((await first).phase,'continue');assert.equal(f.stats.creates,1);assert.equal((await finish(f)).status,'ready');assert.equal(f.stats.creates,4);
}finally{f.raw.close()}
console.log('PASS one-time private server bootstrap: exact scoped account and quota, generated IDs before POST, lost-ack same-ID safe repair, strict marker/ACL/inventory, concurrency, no adoption/rebinding/public permission or credentials. Synthetic only.');

// Invoke the actual exported private WorkerEntrypoint with one-use operator
// authorization; no public HTTP path or ordinary Drive RPC can call it.
f=fixture();try{
 const operator=new ServerStorageBootstrap({},f.env),token='a7'.repeat(32),other='b8'.repeat(32),now=Math.floor(Date.now()/1000),realFetch=globalThis.fetch;
 globalThis.fetch=f.fetcher;
 try{
  assert.equal(typeof ServerStorageBootstrap.prototype.fetch,'undefined');
  assert.equal(typeof ServerStorageBootstrap.prototype.scheduled,'undefined');
  f.env.SERVER_DRIVE_BOOTSTRAP_ENABLED='false';
  assert.deepEqual(await operator.bootstrap(token),{status:'disabled'});
  f.env.SERVER_DRIVE_BOOTSTRAP_ENABLED='true';
  assert.deepEqual(await operator.bootstrap(token),{status:'denied'});
  f.env.SERVER_DRIVE_BOOTSTRAP_OPERATOR_TOKEN=token;
  for(const expiry of [String(now-1),String(now+901),'bad']){
   f.env.SERVER_DRIVE_BOOTSTRAP_EXPIRES_AT=expiry;
   assert.deepEqual(await operator.bootstrap(token),{status:'denied'});
  }
  f.env.SERVER_DRIVE_BOOTSTRAP_EXPIRES_AT=String(now+600);
  assert.deepEqual(await operator.bootstrap(other),{status:'denied'});
  assert.deepEqual(await operator.bootstrap({token}),{status:'denied'});
  for(const path of ['/bootstrap','/api/server-storage-bootstrap','/ServerStorageBootstrap','/hooks/server-storage-bootstrap']){
   assert.equal((await portal.fetch(new Request('https://workflow.example.test'+path,{method:'POST',body:JSON.stringify({token})}),f.env,{})).status,404);
  }
  assert.equal(f.stats.calls,0);assert.equal(f.raw.prepare('SELECT COUNT(*) n FROM server_drive_bootstrap_operator').get().n,0);
  f.state.loseAt=1;
  const twins=await Promise.all([operator.bootstrap(token),operator.bootstrap(token)]);
  assert.deepEqual(twins.map(x=>x.status).sort(),['denied','pending']);
  assert.equal(f.stats.creates,1);
  const before=f.stats.calls;
  assert.deepEqual(await operator.bootstrap(token),{status:'denied'});
  assert.equal(f.stats.calls,before);
  for(const [i,phaseToken] of [other,'c9'.repeat(32),'da'.repeat(32),'eb'.repeat(32)].entries()){
   f.env.SERVER_DRIVE_BOOTSTRAP_OPERATOR_TOKEN=phaseToken;
   const before=f.stats.calls,posts=f.stats.posts;
   const q=await operator.bootstrap(phaseToken);
   assert(f.stats.calls-before<=40,'named RPC request budget');
   assert(f.stats.posts-posts<=1,'named RPC single creation');
   if(i===3){assert.equal(q.status,'ready');assert.equal(f.stats.posts,4)}else{assert.equal(q.phase,'continue');assert.equal(q.verifiedFolders,i+2);assert.deepEqual(Object.values(q.reservedRoots),f.ids)}
   assert.equal((await operator.bootstrap(phaseToken)).status,'denied');
  }
  const receipts=f.raw.prepare('SELECT * FROM server_drive_bootstrap_operator').all();
  assert.equal(receipts.length,5);
  assert(receipts.every(r=>/^[a-f0-9]{64}$/.test(r.token_hash)&&r.token_hash!==token&&r.token_hash!==other));
 }finally{globalThis.fetch=realFetch}
}finally{f.raw.close()}
console.log('PASS named operator-only bootstrap: disabled/missing/expired/mismatched denied before provider, no public HTTP or scheduler, concurrent/replayed token consumed once, fresh owner authorization repairs exact IDs.');

// Identity discovery does not need a preconfigured permission ID, never reads
// or mutates roots, and uses the same one-use admission as actual creation.
f=fixture();try{
 const operator=new ServerStorageBootstrap({},f.env),now=Math.floor(Date.now()/1000),realFetch=globalThis.fetch;
 globalThis.fetch=f.fetcher;
 try{
  delete f.env.SERVER_DRIVE_OWNER_PERMISSION_ID;
  const arm=n=>{const token=n.repeat(64);f.env.SERVER_DRIVE_BOOTSTRAP_OPERATOR_TOKEN=token;f.env.SERVER_DRIVE_BOOTSTRAP_EXPIRES_AT=String(now+600);return token};
  f.env.SERVER_DRIVE_BOOTSTRAP_ENABLED='false';
  assert.deepEqual(await operator.probeIdentity(arm('1')),{status:'disabled'});assert.equal(f.stats.calls,0);
  f.env.SERVER_DRIVE_BOOTSTRAP_ENABLED='true';
  assert.deepEqual(await operator.probeIdentity('0'.repeat(64)),{status:'denied'});assert.equal(f.stats.calls,0);
  const token=arm('2');
  assert.deepEqual(await operator.probeIdentity(token),{status:'verified',ownerPermissionId:'owner',email:'storage-fixture@example.test',quota:{limit:15000000000,usage:100}});
  assert.equal(f.stats.calls,2,'only exact account listing and About');
  assert.equal(f.stats.posts,0);assert.equal(f.stats.generate,0);
  assert.equal(f.raw.prepare('SELECT COUNT(*) n FROM server_drive_bootstrap').get().n,0);
  assert.deepEqual(await operator.probeIdentity(token),{status:'denied'});
  assert.deepEqual(await operator.bootstrap(token),{status:'denied'},'cannot reuse probe token for mutation');
  assert.equal(f.stats.calls,2);
  f.state.project='pr_other';assert.deepEqual(await operator.probeIdentity(arm('3')),{status:'pending'});assert.equal(f.stats.calls,3,'wrong project denies before About');
  f.state.project='pr_exact';f.env.SERVER_DRIVE_OWNER_PERMISSION_ID='different-owner';
  assert.deepEqual(await operator.probeIdentity(arm('4')),{status:'pending'});assert.equal(f.stats.calls,5);
  delete f.env.SERVER_DRIVE_OWNER_PERMISSION_ID;
  f.env.WORKFLOW_DRIVE_COMPOSIO_API_KEY=f.env.SERVER_DRIVE_COMPOSIO_API_KEY;
  assert.deepEqual(await operator.probeIdentity(arm('5')),{status:'pending'});assert.equal(f.stats.calls,5,'no auth-provider alias');
  assert.equal(f.stats.posts,0);assert.equal(f.stats.generate,0);assert.equal(f.raw.prepare('SELECT COUNT(*) n FROM server_drive_bootstrap').get().n,0);
 }finally{globalThis.fetch=realFetch}
}finally{f.raw.close()}
console.log('PASS private identity probe: exact scoped account + fixed About only, no configured owner required, no roots, cross-method replay denied, wrong project/owner/auth alias fail closed.');

// Any lineage setting disables bootstrap and probe, including the admission
// receipt. An existing journal is never rebound or reinitialized by lineage.
f=fixture();try{
 const operator=new ServerStorageBootstrap({},f.env),token='d8'.repeat(32),now=Math.floor(Date.now()/1000),realFetch=globalThis.fetch;
 f.env.SERVER_DRIVE_IDENTITY_LINEAGE='{}';f.env.SERVER_DRIVE_BOOTSTRAP_OPERATOR_TOKEN=token;f.env.SERVER_DRIVE_BOOTSTRAP_EXPIRES_AT=String(now+600);globalThis.fetch=f.fetcher;
 try{
  assert.deepEqual(await f.run(),{status:'disabled'});
  assert.deepEqual(await operator.bootstrap(token),{status:'disabled'});
  assert.deepEqual(await operator.probeIdentity(token),{status:'disabled'});
  assert.equal(f.stats.calls,0);assert.equal(f.raw.prepare('SELECT COUNT(*) n FROM server_drive_bootstrap').get().n,0);
  assert.equal(f.raw.prepare('SELECT COUNT(*) n FROM server_drive_bootstrap_operator').get().n,0);
 }finally{globalThis.fetch=realFetch}
}finally{f.raw.close()}
console.log('PASS lineage cannot reinitialize bootstrap, probe, or consume operator admission.');
