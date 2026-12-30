import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {nativeGenesis,readUploadCandidateSnapshot,resolveUploadDriveMedia,verifyNativeMediaHistorical,verifiedVideoDurationMs} from '../worker/run-lifecycle.js';
import {uploadMetadata,decodeUploadMetadata} from '../worker/upload-metadata.js';
import {uploadDriveMedia,uploadDriveMediaGrantFence} from '../worker/upload-drive-media.js';
import {execFileSync} from 'node:child_process';
import {canonical} from '../worker/canonical-manual-assignment.js';
import {currentRun} from './current-run-fixture.mjs';
import {uploadCandidates,projectUploadCandidate} from '../worker/upload-candidates.js';
const nativeDigest=crypto.subtle.digest.bind(crypto.subtle);
crypto.subtle.digest=async (algorithm,bytes)=>algorithm==='MD5'?Uint8Array.from(createHash('md5').update(bytes).digest()).buffer:nativeDigest(algorithm,bytes);
const root=new URL('../../',import.meta.url),sha=(s,a='sha256')=>createHash(a).update(s).digest('hex');
const blob=s=>typeof s==='string'?{oid:sha('blob '+Buffer.byteLength(s)+'\0'+s,'sha1'),text:s,byteSize:Buffer.byteLength(s),isBinary:false,isTruncated:false}:null;
const repo={nameWithOwner:'pidailey/workflow',databaseId:1510420184,owner:{databaseId:316597086}};
let h='a'.repeat(40),revoked=false,headRace=false,headReads=0,providerCalls=0;
const paths={},calls=[],snapshots=new Map();
const load=x=>{const [head,path]=x.split(':',2);const source=head===h?paths:snapshots.get(head)||{};return source[path]??(path==='workflow.json'?readFileSync(new URL(path,root),'utf8'):undefined)};
const tree=x=>{const [head,path]=x.split(':',2),prefix=path+'/',source=head===h?paths:snapshots.get(head)||{};const entries=Object.keys(source).filter(k=>k.startsWith(prefix)).map(k=>({name:k.slice(prefix.length),mode:33188,type:'blob',object:{oid:blob(source[k]).oid}}));return entries.length?{oid:sha(path,'sha1'),entries}:null};
const fetcher=async(url,req)=>{if(url!=='https://api.github.com/graphql'){providerCalls++;throw Error('Unexpected provider call')}
 const {operationName:o,variables:v}=JSON.parse(req.body);calls.push({o,v});let r={...repo};
 if(o==='LifecycleHead'){headReads++;r.ref={target:{oid:headRace&&headReads>1?'b'.repeat(40):h}}}
 else if(o==='LifecycleFile')r.item=blob(load(v.path));
 else if(o==='LifecycleDetails'||o==='UploadReviewReports'){for(const [k,x] of Object.entries(v))r[k]=k.endsWith('tree')?tree(x):blob(load(x));}
 else if(o==='LifecycleDetail'){r.tree=tree(v.tree);r.state=blob(load(v.state));r.arts=blob(load(v.arts))}
 else throw Error('Unexpected '+o);
 return Response.json({data:{repository:r}})
};
function adapter(raw){return {prepare(sql){const p=raw.prepare(sql);const bind=(...args)=>({first:async()=>p.get(...args)||null,all:async()=>({results:p.all(...args)}),run:async()=>({success:true,meta:{changes:Number(p.run(...args).changes)}})});return {bind,...bind()}}}}
const accounts=new DatabaseSync(':memory:'),db=new DatabaseSync(':memory:');
accounts.exec('CREATE TABLE drive_profiles(id TEXT,email TEXT,payload TEXT,active INT); CREATE TABLE drive_access_keys(profile TEXT,email TEXT,folder_id TEXT,key_file_id TEXT,created TEXT);');
db.exec(readFileSync(new URL('../../portal/migrations/0011_run_ownership.sql',import.meta.url),'utf8'));
for(const [id,email,folder] of [['googledrive_a','a@example.test','A'],['googledrive_b','b@example.test','B']]){accounts.prepare('INSERT INTO drive_profiles VALUES(?,?,?,1)').run(id,email,'{}');accounts.prepare('INSERT INTO drive_access_keys VALUES(?,?,?,?,?)').run(id,email,folder,'K','generation-1')}
const env={GITHUB_TOKEN:'github_pat_'+'x'.repeat(40),DB:adapter(accounts),WORKFLOW_DB:adapter(db)};
const ownerA=sha(JSON.stringify(['workflow-run-creator-v1','A','a@example.test'])),ownerB=sha(JSON.stringify(['workflow-run-creator-v1','B','b@example.test']));
const actor=(profile='googledrive_a',access='full')=>({actor:async()=>revoked?null:{profile,access}});
const seed=async(run,ci,owner,profile)=>{
 const v=await nativeGenesis(env,fetcher,h,{run,format:'clip',topic:'A fixture topic',brief:'No private data',quote:'Create video/'+run},ci);
 for(const [name,body] of Object.entries(v.files))paths['runs/'+run+'/'+name]=body;
 db.prepare("INSERT INTO run_ownership(pipeline,run,creation_instance,creator_id,drive_profile,base_head,state_sha256,created,status) VALUES('video',?,?,?,?,?,?,1,'pending')").run(run,ci,owner,profile,'c'.repeat(40),sha(v.files['state.json']));
 db.prepare("UPDATE run_ownership SET status='verified',creation_commit=?,verified=1 WHERE run=? AND creation_instance=?").run(h,run,ci);
 return v;
};
const mine=await seed('mine','1'.repeat(32),ownerA,'googledrive_a');
await seed('other','2'.repeat(32),ownerB,'googledrive_b');
const call=(auth=actor())=>uploadCandidates(env,auth,fetcher);
calls.length=0;
let response=await call();assert.equal(response.status,200);
assert.equal(response.headers.get('cache-control'),'private, no-store');
const v=await response.json();assert.equal(v.available,true);assert.equal(v.candidates.length,0);
const internal=(await readUploadCandidateSnapshot(env,actor(),fetcher)).map(projectUploadCandidate);assert.equal(internal.length,1);
assert.deepEqual(internal[0],{run:'mine',format:'clip',revision:1,creation_instance:'1'.repeat(32),source_head:h,upload_step:'02-upload',state:'pending',final_output_recorded:false,review_recorded:false,final_approval_recorded:false,review_verified:false,final_approved:false,media_available:false,preview_url:null,upload_available:false,reason:'final_output_missing'});
assert(!JSON.stringify(calls).includes('/other/'));assert(!JSON.stringify(v).includes(ownerA));assert(!JSON.stringify(v).includes('A fixture topic'));assert(!JSON.stringify(v).includes('No private data'));
assert.equal((await call(actor('googledrive_a','read_only'))).status,403);
assert.equal((await call(actor(null))).status,403);
let authCount=0;assert.equal((await call({actor:async()=>++authCount===1?{profile:'googledrive_a',access:'full'}:null})).status,403);
revoked=true;assert.equal((await call()).status,403);revoked=false;
response=await call(actor('googledrive_b'));assert.equal((await response.json()).candidates.length,0);assert.equal((await readUploadCandidateSnapshot(env,actor('googledrive_b'),fetcher))[0].state.run,'other');
headRace=true;headReads=0;assert.equal((await call()).status,409);headRace=false;
// Valid canonical bytes for a different current instance must not be selected
// through the stale receipt for the previous generation of the same slug.
const recreated=await nativeGenesis(env,fetcher,h,{run:'mine',format:'clip',topic:'Replacement',brief:'Synthetic',quote:'Create video/mine'},'3'.repeat(32));
for(const [name,body] of Object.entries(recreated.files))paths['runs/mine/'+name]=body;
assert.equal((await (await call()).json()).candidates.length,0);
for(const [name,body] of Object.entries(mine.files))paths['runs/mine/'+name]=body;
// Tampered live registry with new file bytes but old revision journal denied.
paths['runs/mine/artifacts.json']='{"artifacts":[{"type":"final_video","location":"https://drive.google.com/file/d/private"}]}\n';
assert.equal((await call()).status,503);paths['runs/mine/artifacts.json']=mine.files['artifacts.json'];
// Canonical data containing a guessed Drive link or user-supplied file flag
// can never provide media or a preview route in the projection.
const injected={type:'final_video',location:'https://drive.google.com/file/d/private',verified:true,accessible:true,sha256:'d'.repeat(64),size:100};
const projected=projectUploadCandidate({source_head:h,state:mine.state,artifacts:[injected]});
assert.equal(projected.media_available,false);assert.equal(projected.preview_url,null);assert.equal(projected.upload_available,false);assert.equal(projected.final_output_recorded,false);assert(!JSON.stringify(projected).includes('drive.google.com'));
// A structurally linked final review is not enough: independently validate
// exact prior claim, pinned upstream/final/QA report bytes and package receipt
// registration. Even a verified metadata record never promises Drive bytes.
const genesisHead=h;snapshots.set(genesisHead,{...paths});
const priorHead='4'.repeat(40),currentHead='5'.repeat(40),at=new Date().toISOString(),ci='1'.repeat(32);
const f=currentRun({run:'mine',format:'clip',revision:5,doneThrough:'02-upload'});
const art=f.artifacts[0],media={...art,id:'video',file:'final.mp4',accessible:true,sha256:art.format_contract.video_sha256,size:600*1024*1024};
const reviewer=f.manual_assignments['02-upload'].agent;
const metadata={schema:1,title:'Final fixture title',description:'Reviewed description',tags:['one','two'],summary:'Approved summary',metadata_status:'verified',source_status:'verified',source_notes:'Private source note omitted'};
const metadataBytes=Buffer.from(JSON.stringify(metadata)),metadataHash=sha(metadataBytes);
const packageBytes=execFileSync('python',['-c',`import sys,zipfile,io,stat
b=io.BytesIO(); i=zipfile.ZipInfo('upload-metadata.json'); i.compress_type=zipfile.ZIP_DEFLATED; i.external_attr=(stat.S_IFREG|0o600)<<16
with zipfile.ZipFile(b,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:z.writestr(i,sys.stdin.buffer.read())
sys.stdout.buffer.write(b.getvalue())`],{input:metadataBytes});
const packageHash=sha(packageBytes),packageMD5=sha(packageBytes,'md5');
const reports={'01-autoclip.md':'Synthetic reviewed clip report\n','02-upload.md':['Verdict: VERIFIED','Metadata review: VERIFIED','Source review: VERIFIED','Final video SHA256: '+media.sha256,'Upload metadata SHA256: '+metadataHash,''].join('\n'),'01-quality-check.md':'Synthetic independent quality report\n'};
// Remove fields that belong only to the public projection, then fill exact
// canonical state/registry proof fields, not fake provider byte receipts.
const {artifacts:_arts,draft_handoff:_handoff,...base}=f;
const approval={gate:'final',scope_sha256:'7'.repeat(64),quote:'approve upload review',revision:3,at};
base.approval_log=[approval];base.creation_instance=ci;base.publication={mode:'review'};
base.format_review.qa.revision=2;base.format_review.qa.report_sha256=sha(reports['01-quality-check.md']);
for(const step of ['01-autoclip','02-upload'])base.steps[step].report_sha256=sha(reports[step+'.md']);
base.steps['02-upload'].claimed_at=at;base.steps['02-upload'].updated=at;
const packages=[{pipeline:'video',run:'mine',creation_instance:ci,step:'02-upload',sha256:packageHash,md5:packageMD5,size:packageBytes.length,files:{'upload-metadata.json':metadataHash},claimed_at:at,receipt_version:2}];
const registry={artifacts:[media],handoff_packages:packages};
const q={schema:1,creation_instance:ci,reviewed_head:priorHead,reviewed_revision:4,claim_epoch:at,media_sha256:media.sha256,media_size:media.size,qa_scope_sha256:base.format_review.qa.scope_sha256,approval_scope_sha256:approval.scope_sha256,evidence_sha256:'b'.repeat(64),metadata_sha256:metadataHash,metadata_package_sha256:packageHash,report_sha256:base.steps['02-upload'].report_sha256,upstream_reports_sha256:sha(canonical({'01-autoclip':base.steps['01-autoclip'].report_sha256})),reviewer,at,verdict:'verified'};
const prior=structuredClone(base);prior.revision=4;prior.steps['02-upload'].state='claimed';delete prior.steps['02-upload'].report_sha256;
const stateFiles=(s,includeFinal)=>{const state={...s,revision_log:[{revision:s.revision,state_sha256:sha(canonical(s)),artifacts_sha256:sha(canonical(registry))}]};return {'runs/mine/state.json':canonical(state)+'\n','runs/mine/artifacts.json':canonical(registry)+'\n',...Object.fromEntries(Object.entries(reports).filter(([n])=>includeFinal||n!=='02-upload.md').map(([n,v])=>['runs/mine/'+n,v]))}};
snapshots.set(priorHead,{...stateFiles(prior,false)});h=currentHead;Object.assign(paths,stateFiles({...base,final_review:q},true));
const verified=await (await call()).json();assert.equal(verified.candidates[0].review_verified,true);assert.equal(verified.candidates[0].final_approved,true);assert.equal(verified.candidates[0].reason,'approved_review_pending_media');assert.equal(verified.candidates[0].media_available,false);assert.equal(verified.candidates[0].upload_available,false);assert.equal(verified.candidates[0].preview_url,null);assert(!JSON.stringify(verified).includes(metadataHash));
paths['runs/mine/02-upload.md']='Changed physical report\n';
const badReview=await (await call()).json();assert.equal(badReview.candidates.length,0);const invalid=(await readUploadCandidateSnapshot(env,actor(),fetcher)).map(projectUploadCandidate)[0];assert.equal(invalid.review_verified,false);assert.equal(invalid.reason,'upload_review_required');
paths['runs/mine/02-upload.md']=reports['02-upload.md'];
const oldClaim=snapshots.get(priorHead);snapshots.set(priorHead,{...oldClaim,'runs/mine/01-autoclip.md':'Different upstream report\n'});assert.equal((await (await call()).json()).candidates.length,0);snapshots.set(priorHead,oldClaim);
// Read exactly the selected creator's reviewed metadata package using the
// existing private handoff receipt and provider GET. No browser agent value,
// source URLs, ZIP, hashes, private source notes or provider IDs are projected.
for(const migration of ['0018_creator_run_drive.sql','0028_server_run_drive.sql','0031_manual_handoff.sql'])accounts.exec(readFileSync(new URL('../migrations/'+migration,import.meta.url),'utf8'));
const layout={captions:'captions',manifest:'manifest',packages:'packages',temporary:'temporary',thumbnails:'thumbnails',videos:'videos'},storageIdentity='d'.repeat(64);
accounts.prepare("INSERT INTO server_run_drive(pipeline,run,creation_instance,creator_id,source_head,storage_identity,folder_id,layout_json,status,created,updated) VALUES('video',?,?,?,?,?,?,?,'active',1,1)").run('mine',ci,ownerA,genesisHead,storageIdentity,'folder',JSON.stringify(layout));
const req={run:'mine',creation_instance:ci,expected_head:currentHead,expected_revision:5};let reads=0,badProvider=false,rotateDuringRead=false;
env.WORKFLOW_DRIVE_PROVIDER={serverStorageHandoff:async(s,verb,args)=>{reads++;assert.deepEqual(s,{pipeline:'video',run:'mine',creation_instance:ci});assert.equal(verb,'get');assert.deepEqual(args,{expectedIdentity:storageIdentity,folderId:'folder',containerId:'packages',fileId:'private-package-id',sha256:packageHash,md5:packageMD5,size:packageBytes.length});if(rotateDuringRead)revoked=true;const bytes=Uint8Array.from(packageBytes);if(badProvider)bytes[0]^=1;return {state:'ready',identity:storageIdentity,fileId:'private-package-id',sha256:packageHash,size:bytes.length,bytes}}};
const getMeta=(body=req,auth=actor())=>uploadMetadata(env,body,auth,fetcher);
assert.equal((await getMeta()).status,409);assert.equal(reads,0);
accounts.prepare("INSERT INTO manual_run_handoff(pipeline,run,creation_instance,step,sha256,md5,size,creator_id,agent,claimed_at,storage_identity,file_id,status,created,updated) VALUES('video',?,?,?,?,?,?,?,?,?,?,?,'ready',1,1)").run('mine',ci,'02-upload',packageHash,packageMD5,packageBytes.length,ownerA,reviewer,at,storageIdentity,'private-package-id');
assert.equal((await getMeta(req,actor('googledrive_b'))).status,403);assert.equal((await getMeta({...req,expected_head:'c'.repeat(40)})).status,409);assert.equal((await getMeta({...req,agent:'Muse'})).status,400);assert.equal(reads,0);
const payload=await (await getMeta()).json();assert.deepEqual(payload,{run:'mine',creation_instance:ci,source_head:currentHead,revision:5,metadata:{title:metadata.title,description:metadata.description,tags:metadata.tags,summary:metadata.summary}});assert(!JSON.stringify(payload).includes('Private source note'));assert.equal(reads,1);
badProvider=true;assert.equal((await getMeta()).status,503);badProvider=false;rotateDuringRead=true;assert.equal((await getMeta()).status,403);rotateDuringRead=false;revoked=false;
// Deflated canonical Python package accepted; ZIP tampering/extra bytes/
// wrong hash and ambiguous JSON cannot pass even with other valid metadata.
assert.equal((await decodeUploadMetadata(Uint8Array.from(packageBytes),metadataHash)).title,metadata.title);
await assert.rejects(decodeUploadMetadata(Uint8Array.from(packageBytes),'e'.repeat(64)));
await assert.rejects(decodeUploadMetadata(Uint8Array.from([...packageBytes,0]),metadataHash));
const crcTamper=Uint8Array.from(packageBytes);crcTamper[14]^=1;await assert.rejects(decodeUploadMetadata(crcTamper,metadataHash));
// Current manual Upload path: exact creator, selected canonical reviewed
// video, active server storage, one explicit private permission mutation,
// fresh provider pre/post callback and durable duplicate-write prevention.
accounts.exec(readFileSync(new URL('../migrations/0033_upload_drive_readers.sql',import.meta.url),'utf8'));
const session={id:'A'.repeat(22),revision:1,sessionHash:'a'.repeat(64)};
const grantAuth=(profile='googledrive_a',access='full')=>({session,identity:async()=>revoked?null:{...session,status:'approved',access,drive_profile:profile,key_created:'generation-1',email:profile==='googledrive_b'?'b@example.test':'a@example.test',owner_ref:profile==='googledrive_b'?ownerB:ownerA}});
// Current creator selection and an independent historic producer source
// prove the exact final native journal scope. The artifact was earlier
// assigned to its producer under a canonical non-external capability.
env.NATIVE_FINAL_MEDIA_SCOPE_ENABLED='1';
const selectedNative=await resolveUploadDriveMedia(env,req,grantAuth(),fetcher);
const measured=(version,seconds,extra={})=>({type:'final_video',verified:true,accessible:true,sha256:'d'.repeat(64),[version===7?'short_contract':'format_contract']:{video_sha256:'d'.repeat(64),actual_video_duration_seconds:seconds,technical_timing_status:'measured',...extra}});
assert.equal(verifiedVideoDurationMs(7,measured(7,40.123456)),40123);
assert.equal(verifiedVideoDurationMs(8,measured(8,1200.456789)),1200457);
assert.equal(verifiedVideoDurationMs(9,measured(9,45.0005)),45001);
for(const [version,artifact] of [['7',measured('7',40)],[6,measured(6,40)],[7,measured(7,20)],[8,measured(8,1501)],[9,measured(9,51)],[7,measured(7,'40')],[8,measured(8,NaN)],[9,measured(9,40,{technical_timing_status:'estimated'})],[7,measured(7,40,{video_sha256:'a'.repeat(64)})],[7,measured(7,undefined)]])assert.equal(verifiedVideoDurationMs(version,artifact),null);
assert.equal(selectedNative.nativeMediaDurationMs,45000);

assert.equal(selectedNative.nativeMediaScope.creator_id,ownerA);assert.equal(selectedNative.nativeMediaScope.artifact_sha256,media.sha256);assert.equal(selectedNative.nativeMediaScope.approval_scope_sha256,approval.scope_sha256);
const producerHead='9'.repeat(40),producerFixture=currentRun({run:'mine',format:'clip',revision:2,approvals:{topic:'approved'}}),{artifacts:producerArtifacts,draft_handoff:producerDraft,...producerState}=producerFixture;
producerState.creation_instance=ci;const producerRegistry={artifacts:producerArtifacts,handoff_packages:[]};
const producerJournal={...producerState,revision_log:[{revision:2,state_sha256:sha(canonical(producerState)),artifacts_sha256:sha(canonical(producerRegistry))}]};
snapshots.set(producerHead,{'runs/mine/state.json':canonical(producerJournal)+'\n','runs/mine/artifacts.json':canonical(producerRegistry)+'\n'});
const assignedProducer=producerState.manual_assignments['01-autoclip'];
const historicLease={upload_id:'a'.repeat(64),job_id:'b'.repeat(32),account_id:'portal-'+'P'.repeat(22),run_id:'mine',step_id:'01-autoclip',agent:assignedProducer.agent,generation:2,selection_revision:assignedProducer.selection_revision,lease_epoch:1,claimed_at:assignedProducer.iat+1,source_head:producerHead,source_revision:2,input_digest:assignedProducer.input_digest,creation_instance:ci,creator_id:ownerA};
assert.equal(await verifyNativeMediaHistorical(env,req,grantAuth(),selectedNative.nativeMediaScope,historicLease,fetcher),true);
for(const altered of [{agent:assignedProducer.agent==='Gemini'?'Claude':'Gemini'},{source_head:'7'.repeat(40)},{step_id:'02-upload'},{input_digest:'8'.repeat(64)},{selection_revision:99},{claimed_at:assignedProducer.exp},{creator_id:ownerB},{account_id:'console-master-'+'a'.repeat(64)}])assert.equal(await verifyNativeMediaHistorical(env,req,grantAuth(),selectedNative.nativeMediaScope,{...historicLease,...altered},fetcher),false);
assert.equal(await verifyNativeMediaHistorical(env,req,grantAuth('googledrive_b'),selectedNative.nativeMediaScope,historicLease,fetcher),false);
assert.equal(await verifyNativeMediaHistorical(env,req,grantAuth(),{...selectedNative.nativeMediaScope,artifact_sha256:'a'.repeat(64)},historicLease,fetcher),false);
let driveState='grant_required',driveFile='selected-final-private-id',driveReads=0,driveWrites=0,loseGrant=false,staleFence=false,badResult=false;
// Metadata-only manual preview supports a 600 MiB long output without buffering its bytes.
assert(media.size>512*1024*1024);
const exactDriveParams={expectedIdentity:storageIdentity,folderId:'folder',containerId:'videos',filename:'final.mp4',sha256:media.sha256,size:media.size,email:'a@example.test'};
const driveMedia=(body={action:'inspect',...req},auth=grantAuth())=>uploadDriveMedia(env,body,auth,fetcher);
const drivePayload=async(body,auth)=>{const r=await driveMedia(body,auth);assert.equal(r.status,200);return r.json()};
env.WORKFLOW_DRIVE_PROVIDER.serverStorageUploadView=async(scope,verb,args)=>{
 assert.deepEqual(scope,{pipeline:'video',run:'mine',creation_instance:ci});
 if(verb==='inspect'){
  driveReads++;assert.deepEqual(args,exactDriveParams);
  if(badResult)return {identity:storageIdentity,sha256:media.sha256,size:media.size,state:'ready',fileId:'https://evil.test',access:'reader'};
  return {identity:storageIdentity,sha256:media.sha256,size:media.size,state:driveState,access:driveState==='ready'?'reader':'none',...(driveState==='missing'?{}:{fileId:driveFile})};
 }
 assert.equal(verb,'grant-reader');assert.equal(args.confirmed,true);assert.equal(args.expectedFileId,driveFile);
 assert.deepEqual(Object.fromEntries(Object.keys(exactDriveParams).map(k=>[k,args[k]])),exactDriveParams);
 const authorization=args.authorization;
 assert.equal(authorization.id,session.id);assert.equal(authorization.revision,session.revision);assert.equal(authorization.sessionHash,session.sessionHash);
 assert.equal(authorization.creator_id,ownerA);assert.equal(authorization.creation_commit,genesisHead);assert.equal(authorization.expected_head,currentHead);assert.equal(authorization.expected_revision,5);
 assert.match(authorization.grant_id,/^[a-f0-9]{64}$/);assert.match(authorization.grant_token,/^[a-f0-9]{32}$/);
 assert.equal(await uploadDriveMediaGrantFence(env,scope,{...args,email:'wrong@example.test'},grantAuth(),fetcher),false);
 assert.equal(await uploadDriveMediaGrantFence(env,scope,{...args,expectedFileId:'wrong'},grantAuth(),fetcher),false);
 assert.equal(await uploadDriveMediaGrantFence(env,scope,{...args,authorization:{...authorization,grant_token:'8'.repeat(32)}},grantAuth(),fetcher),false);
 if(staleFence){headRace=true;headReads=2;assert.equal(await uploadDriveMediaGrantFence(env,scope,args,grantAuth(),fetcher),false);headRace=false;throw Error('stale head before provider mutation')}
 assert.equal(await uploadDriveMediaGrantFence(env,scope,args,grantAuth(),fetcher),true);
 driveWrites++;
 if(loseGrant)throw Error('ambiguous permission response');
 driveState='ready';assert.equal(await uploadDriveMediaGrantFence(env,scope,args,grantAuth(),fetcher),true);
 return {identity:storageIdentity,sha256:media.sha256,size:media.size,state:'ready',access:'reader',fileId:driveFile};
};
const inspectBody={action:'inspect',...req},grantBody={action:'grant-reader',...req,confirmed:true};
assert.equal((await driveMedia(inspectBody,grantAuth('googledrive_b'))).status,403);
assert.equal((await driveMedia(inspectBody,grantAuth('googledrive_a','read_only'))).status,403);
assert.equal((await driveMedia({...grantBody,confirmed:false})).status,400);
assert.equal((await driveMedia({...grantBody,email:'wrong@example.test'})).status,400);
assert.equal((await driveMedia({...inspectBody,expected_head:'7'.repeat(40)})).status,409);
assert.equal(driveReads,0);assert.equal(driveWrites,0);
driveState='missing';assert.deepEqual(await drivePayload(inspectBody),{run:'mine',creation_instance:ci,source_head:currentHead,revision:5,state:'missing',filename:'final.mp4'});
driveState='grant_required';assert.deepEqual(await drivePayload(inspectBody),{run:'mine',creation_instance:ci,source_head:currentHead,revision:5,state:'reader_required',filename:'final.mp4'});
badResult=true;assert.equal((await drivePayload(inspectBody)).state,'unavailable');badResult=false;
assert.equal(driveWrites,0);
const grantRace=await Promise.all(Array.from({length:6},()=>driveMedia(grantBody)));
const raceBodies=await Promise.all(grantRace.map(r=>r.json()));
assert.equal(driveWrites,1);assert(raceBodies.some(x=>x.state==='ready'));assert.equal(accounts.prepare('SELECT count(*) n FROM upload_drive_readers').get().n,1);
const ready=await drivePayload(inspectBody);
assert.deepEqual(ready,{run:'mine',creation_instance:ci,source_head:currentHead,revision:5,state:'ready',filename:'final.mp4',view_url:'https://drive.google.com/file/d/'+driveFile+'/view',preview_url:'https://drive.google.com/file/d/'+driveFile+'/preview',download_url:'https://drive.google.com/uc?export=download&id='+driveFile});
assert(!JSON.stringify(ready).includes('a@example.test'));assert(!JSON.stringify(ready).includes(storageIdentity));assert.equal(accounts.prepare('SELECT state FROM upload_drive_readers').get().state,'ready');
assert.equal((await drivePayload(grantBody)).state,'ready');assert.equal(driveWrites,1);
// Removed/revoked Drive reader: a historical successful grant is no longer
// proof and never silently recreates a permission.
driveState='grant_required';assert.equal((await drivePayload(inspectBody)).state,'unavailable');assert.equal((await drivePayload(grantBody)).state,'unavailable');assert.equal(driveWrites,1);
// A different verified file can have its own explicit permission. Ambiguous
// dispatch blocks retries until readback actually confirms the exact reader.
driveFile='replacement-verified-file';loseGrant=true;
assert.equal((await driveMedia(grantBody)).status,503);assert.equal(driveWrites,2);
assert.equal(accounts.prepare("SELECT state FROM upload_drive_readers WHERE file_id=?").get(driveFile).state,'uncertain');
loseGrant=false;assert.equal((await drivePayload(grantBody)).state,'unavailable');assert.equal(driveWrites,2);
driveState='ready';assert.equal((await drivePayload(inspectBody)).state,'ready');assert.equal(driveWrites,2);assert.equal(accounts.prepare("SELECT state FROM upload_drive_readers WHERE file_id=?").get(driveFile).state,'ready');
driveFile='stale-reviewed-file';driveState='grant_required';staleFence=true;
assert.equal((await driveMedia(grantBody)).status,503);assert.equal(driveWrites,2);staleFence=false;
assert.equal((await drivePayload(inspectBody)).state,'unavailable');
assert(!JSON.stringify(accounts.prepare('SELECT * FROM upload_drive_readers').all()).includes('a@example.test'));
console.log('PASS manual Upload Drive selected scope: live reader proof, six-way grant CAS, exact pre/post canonical fence, ambiguous grant blocked/reconciled, no arbitrary locator, no public ACL.');

// Restore genesis for the tombstone test below.
h=genesisHead;for(const key of Object.keys(paths))delete paths[key];Object.assign(paths,snapshots.get(genesisHead));
// Canonical tombstone independently suppresses a stale still-visible Git run.
db.prepare("INSERT INTO run_ownership_deletions VALUES('video',?,?,?,?,?,?,?)").run('mine','1'.repeat(32),ownerA,'e'.repeat(40),'f'.repeat(40),1,2);
assert.equal((await (await call()).json()).candidates.length,0);
assert.equal(providerCalls,0);
console.log('PASS creator-only upload candidates: canonical scope, no cross-owner or stale instance reads, tamper and head race denied, no physical media inference or provider call');
