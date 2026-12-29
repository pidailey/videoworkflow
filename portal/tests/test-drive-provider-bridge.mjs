import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {listDriveAccounts,keyMetadata,registeredDriveAccount,discoverDriveIdentities,driveOperation,WorkflowDriveProvider} from '../worker/drive-provider.js';
import {authTokenReady} from '../worker/auth.js';
import {sendCode,SENDER} from '../worker/mail.js';
import {privateDriveAccounts,readWorkflowKeyMetadata} from '../../console/worker/native-sync.js';
const sha=x=>createHash('sha256').update(x).digest('hex'),md5=x=>createHash('md5').update(x).digest('hex');
const env={WORKFLOW_COMPOSIO_API_KEY:'fixture-not-real-credential',WORKFLOW_COMPOSIO_USER_ID:'fixture-owner'};
const profile='googledrive_fixture',account={id:'fixture-connection',word_id:profile},email='fixture@example.test';
const token='a'.repeat(43),folder='root-folder',key='key-file',runFolder='managed-run';
const root={id:folder,name:'subhajit-workflow',mimeType:'application/vnd.google-apps.folder',ownedByMe:true,shared:false,trashed:false,parents:['my-drive']};
const item={id:runFolder,name:'my-run',description:'Pidailey managed run video/my-run '+'a'.repeat(32),mimeType:root.mimeType,ownedByMe:true,shared:false,trashed:false,parents:[folder]};
const keyFile={id:key,name:'auth.subhajitkey',mimeType:'application/octet-stream',ownedByMe:true,shared:false,trashed:false,parents:[folder],size:'44',sha256Checksum:sha(token+'\n'),md5Checksum:md5(token+'\n')};
const registrations=[{profile,email,folder_id:folder,key_file_id:key}];
let alien=false,sharedExperimental=false,badIdentity=false,badRoot=false,badMarker=false,badRootAcl=false,badKeyAcl=false,badKeyParent=false,writes=0,reads=0,listed=0;
let transportAccount=account,alternates=[];
let expectedKey=env.WORKFLOW_COMPOSIO_API_KEY,expectedUser=env.WORKFLOW_COMPOSIO_USER_ID,expectedConfig=null,badConfig=false,disabledConfig=false;
const fetcher=async(url,opts)=>{
 const u=new URL(url);assert.equal(u.origin,'https://backend.composio.dev');assert.equal(opts.headers['x-api-key'],expectedKey);
 if(u.pathname==='/api/v3/connected_accounts'){
  listed++;assert.equal(u.searchParams.get('user_ids'),expectedUser);assert.equal(u.searchParams.get('toolkit_slugs'),'googledrive');assert.equal(u.searchParams.get('account_type'),'PRIVATE');assert.equal(u.searchParams.get('auth_config_ids'),expectedConfig);
  return Response.json({items:[transportAccount,...alternates].map(({id,word_id})=>({id,word_id,user_id:alien?'different-owner':expectedUser,status:'ACTIVE',account_type:'PRIVATE',experimental:{account_type:sharedExperimental?'SHARED':'PRIVATE'},...(expectedConfig?{auth_config:{id:badConfig?'ac_wrong':expectedConfig,is_disabled:disabledConfig}}:{}),toolkit:{slug:'googledrive'}}))});
 }
 const body=JSON.parse(opts.body);assert.equal(body.user_id,expectedUser);assert([transportAccount,...alternates].some(a=>a.id===body.connected_account_id));
 const tool=u.pathname.split('/').at(-1),args=body.arguments;let data={};
 if(tool==='GOOGLEDRIVE_GET_ABOUT'){reads++;data={user:{emailAddress:badIdentity?'other@example.test':alternates.find(x=>x.id===body.connected_account_id)?.email||email},secret:'ignored'}}
 else if(tool==='GOOGLEDRIVE_GET_FILE_METADATA'){reads++;data=args.fileId===key?{...keyFile,parents:badKeyParent?['other-root']:keyFile.parents}:args.fileId===folder?{...root,name:badRoot?'not-managed':root.name}:args.fileId===runFolder?{...item,description:badMarker?'not-managed':item.description}:{};data={...data,private_response:'must not leak'}}
 else if(tool==='GOOGLEDRIVE_LIST_PERMISSIONS'){reads++;data={permissions:[{type:'user',role:'owner',emailAddress:email},...((args.fileId===folder&&badRootAcl||args.fileId===key&&badKeyAcl)?[{type:'anyone',role:'reader'}]:[])],private_response:'hidden'}}
 else if(tool==='GOOGLEDRIVE_FIND_FILE'){reads++;data={files:[item],incompleteSearch:false}}
 else if(tool==='GOOGLEDRIVE_CREATE_FILE'){writes++;data={id:runFolder,private_response:'hidden'}}
 else if(tool==='GOOGLEDRIVE_CREATE_PERMISSION'){writes++;data={id:'permission',private_response:'hidden'}}
 else if(tool==='GOOGLEDRIVE_TRASH_FILE'){writes++;data={id:runFolder,trashed:true,private_response:'hidden'}}
 else throw Error('Unexpected slug');
 return Response.json({successful:true,data});
};
const rpc={listDriveAccounts:()=>listDriveAccounts(env,fetcher),keyMetadata:rs=>keyMetadata(env,rs,fetcher),driveOperation:(a,s,v)=>driveOperation(env,a,s,v,fetcher)};
const consoleEnv={WORKFLOW_DRIVE_PROVIDER:rpc};
assert.deepEqual(await privateDriveAccounts(consoleEnv),[{...account,alias:''}]);
const oldListed=listed,checked=await readWorkflowKeyMetadata(consoleEnv,[{...registrations[0],keyCreated:'fixture',verifier:'must not forward'}]);
assert.equal(listed,oldListed+1,'one bounded private metadata RPC');
assert.deepEqual(checked,[{profile,size:44,sha:sha(token+'\n'),md5:md5(token+'\n')}]);
assert(!JSON.stringify(checked).includes(token));
badIdentity=true;await assert.rejects(keyMetadata(env,registrations,fetcher));badIdentity=false;
alien=true;await assert.rejects(listDriveAccounts(env,fetcher));alien=false;
sharedExperimental=true;await assert.rejects(listDriveAccounts(env,fetcher));sharedExperimental=false;
await assert.rejects(driveOperation(env,account,'GOOGLEDRIVE_DOWNLOAD_FILE',{file_id:key},fetcher));
await assert.rejects(driveOperation(env,{...account,id:'another-connection'},'GOOGLEDRIVE_GET_ABOUT',{fields:'user(emailAddress)'},fetcher));
const create={name:item.name,mimeType:root.mimeType,parents:[folder],description:item.description,fields:'id'};
await assert.rejects(driveOperation(env,account,'GOOGLEDRIVE_CREATE_FILE',{...create,mimeType:'text/plain'},fetcher));
await assert.rejects(driveOperation(env,account,'GOOGLEDRIVE_CREATE_FILE',{...create,description:'arbitrary'},fetcher));
badRoot=true;await assert.rejects(driveOperation(env,account,'GOOGLEDRIVE_CREATE_FILE',create,fetcher));badRoot=false;
assert.equal(writes,0);assert.deepEqual(await rpc.driveOperation(account,'GOOGLEDRIVE_CREATE_FILE',create),{id:runFolder});
const permission={file_id:runFolder,type:'anyone',role:'reader',allow_file_discovery:false};
await assert.rejects(rpc.driveOperation(account,'GOOGLEDRIVE_CREATE_PERMISSION',{...permission,role:'writer'}));
await assert.rejects(rpc.driveOperation(account,'GOOGLEDRIVE_CREATE_PERMISSION',{...permission,allow_file_discovery:true}));
await assert.rejects(rpc.driveOperation(account,'GOOGLEDRIVE_CREATE_PERMISSION',{...permission,file_id:folder}));
badMarker=true;await assert.rejects(rpc.driveOperation(account,'GOOGLEDRIVE_TRASH_FILE',{file_id:runFolder,fields:'id,trashed'}));badMarker=false;
await assert.rejects(rpc.driveOperation(account,'GOOGLEDRIVE_TRASH_FILE',{file_id:key,fields:'id,trashed'}));
assert.equal(writes,1);assert.deepEqual(await rpc.driveOperation(account,'GOOGLEDRIVE_CREATE_PERMISSION',permission),{ok:true});assert.deepEqual(await rpc.driveOperation(account,'GOOGLEDRIVE_TRASH_FILE',{file_id:runFolder,fields:'id,trashed'}),{id:runFolder,trashed:true});
assert.equal(writes,3);assert(reads>0);
assert.equal(typeof WorkflowDriveProvider.prototype.fetch,'undefined','no public fetch handler on named bridge');
// Separately scoped provider credentials never mix projects/user identities
// with the retained Gmail sender credentials, even when either pair fails.
const dedicated={...env,WORKFLOW_DRIVE_COMPOSIO_API_KEY:'fixture-distinct-drive-project-key',WORKFLOW_DRIVE_COMPOSIO_USER_ID:'fixture-distinct-drive-owner',WORKFLOW_DRIVE_COMPOSIO_AUTH_CONFIG_ID:'ac_fixture'};
expectedKey=dedicated.WORKFLOW_DRIVE_COMPOSIO_API_KEY;expectedUser=dedicated.WORKFLOW_DRIVE_COMPOSIO_USER_ID;expectedConfig=dedicated.WORKFLOW_DRIVE_COMPOSIO_AUTH_CONFIG_ID;
assert.equal((await listDriveAccounts(dedicated,fetcher)).length,1);
assert.deepEqual(await discoverDriveIdentities(dedicated,fetcher),{configured:true,authConfig:expectedConfig,identities:[{profile,email}]});
badConfig=true;await assert.rejects(discoverDriveIdentities(dedicated,fetcher));badConfig=false;
disabledConfig=true;const beforeDisabled=reads;await assert.rejects(discoverDriveIdentities(dedicated,fetcher));assert.equal(reads,beforeDisabled,'disabled Auth Config must not resolve any provider identity');disabledConfig=false;

assert.deepEqual(await keyMetadata(dedicated,registrations,fetcher),checked);
assert.deepEqual(await driveOperation(dedicated,account,'GOOGLEDRIVE_GET_ABOUT',{fields:'user(emailAddress)'},fetcher),{user:{emailAddress:email}});
// The same registered account in another explicitly configured project
// has a distinct provider id and word alias. The logical Console identity,
// key metadata and access-grant reference must remain exactly unchanged.
transportAccount={id:'new-project-connection',word_id:'googledrive_new_project_alias'};
assert.deepEqual(await keyMetadata(dedicated,registrations,fetcher),checked);
const disconnected={profile:'googledrive_disconnected_legacy',email:'disconnected@example.test',folder_id:'old-private-root',key_file_id:'old-key-file'};
assert.deepEqual(await keyMetadata(dedicated,[...registrations,disconnected],fetcher),checked);
assert.deepEqual(await keyMetadata(dedicated,[disconnected],fetcher),[]);
await assert.rejects(registeredDriveAccount(dedicated,disconnected,fetcher));
const mapped=await registeredDriveAccount(dedicated,registrations[0],fetcher);
assert.deepEqual(mapped,{...transportAccount,registeredProfile:profile});
assert.deepEqual(await driveOperation(dedicated,{id:mapped.id,word_id:mapped.word_id},'GOOGLEDRIVE_GET_ABOUT',{fields:'user(emailAddress)'},fetcher),{user:{emailAddress:email}});
assert(!JSON.stringify(await keyMetadata(dedicated,registrations,fetcher)).includes(transportAccount.word_id));
alternates=[{id:'duplicate-owner',word_id:'googledrive_duplicate',email}];await assert.rejects(keyMetadata(dedicated,registrations,fetcher));alternates=[];
alternates=[{id:'exact-alias-wrong-identity',word_id:profile,email:'wrong@example.test'}];await assert.rejects(keyMetadata(dedicated,registrations,fetcher));alternates=[];
badRoot=true;await assert.rejects(keyMetadata(dedicated,registrations,fetcher));badRoot=false;
badRootAcl=true;await assert.rejects(keyMetadata(dedicated,registrations,fetcher));badRootAcl=false;
badKeyAcl=true;await assert.rejects(keyMetadata(dedicated,registrations,fetcher));badKeyAcl=false;
badKeyParent=true;await assert.rejects(keyMetadata(dedicated,registrations,fetcher));badKeyParent=false;
await assert.rejects(registeredDriveAccount(dedicated,{...registrations[0],key_file_id:'wrong-key'},fetcher));
await assert.rejects(registeredDriveAccount(dedicated,{...registrations[0],folder_id:'wrong-root'},fetcher));
expectedKey=env.WORKFLOW_COMPOSIO_API_KEY;expectedUser=env.WORKFLOW_COMPOSIO_USER_ID;expectedConfig=null;
await assert.rejects(registeredDriveAccount(env,registrations[0],fetcher),'mismatched word alias needs dedicated pair');
transportAccount=account;expectedKey=dedicated.WORKFLOW_DRIVE_COMPOSIO_API_KEY;expectedUser=dedicated.WORKFLOW_DRIVE_COMPOSIO_USER_ID;expectedConfig=dedicated.WORKFLOW_DRIVE_COMPOSIO_AUTH_CONFIG_ID;
let attempts=0;
await assert.rejects(listDriveAccounts(dedicated,async (url,opts)=>{attempts++;assert.equal(opts.headers['x-api-key'],expectedKey);assert.equal(new URL(url).searchParams.get('user_ids'),expectedUser);return new Response(null,{status:403})}));
assert.equal(attempts,1,'rejected distinct project never falls back to Gmail');
const partials=[
 {...env,WORKFLOW_DRIVE_COMPOSIO_API_KEY:dedicated.WORKFLOW_DRIVE_COMPOSIO_API_KEY},
 {...env,WORKFLOW_DRIVE_COMPOSIO_USER_ID:dedicated.WORKFLOW_DRIVE_COMPOSIO_USER_ID},
 {...dedicated,WORKFLOW_DRIVE_COMPOSIO_API_KEY:''},
 {...dedicated,WORKFLOW_DRIVE_COMPOSIO_USER_ID:''},
 {...dedicated,WORKFLOW_DRIVE_COMPOSIO_API_KEY:null},
 {...dedicated,WORKFLOW_DRIVE_COMPOSIO_AUTH_CONFIG_ID:undefined},
];
for(const partial of partials)await assert.rejects(listDriveAccounts(partial,()=>assert.fail('partial pair must never dispatch a request')));
const readiness={WORKFLOW_OWNER_EMAIL:'owner@example.test',WORKFLOW_DB:{},WORKFLOW_ORIGIN:'https://workflow.example.test',WORKFLOW_AUTH_SECRET:'a3'.repeat(32),WORKFLOW_EMAIL_AUTH_ENABLED:'true',WORKFLOW_GMAIL_CONNECTION_ID:'fixture-gmail-connection',CONSOLE_SHARED:{resolveWorkflowKey(){},verifyWorkflowKey(){},workflowKeyGrant(){},workflowKeyRebind(){}}};
assert.equal(authTokenReady({...env,...readiness}),true);
assert.equal(authTokenReady({...env,...readiness,WORKFLOW_OWNER_EMAIL:undefined}),false);
assert.equal(authTokenReady({...dedicated,...readiness}),true);
for(const partial of partials)assert.equal(authTokenReady({...partial,...readiness}),false);
let gmailCalls=0;
assert.equal(await sendCode({...dedicated,...readiness},email,'123456','login',async(url,opts)=>{
 gmailCalls++;assert.equal(opts.headers['x-api-key'],env.WORKFLOW_COMPOSIO_API_KEY);const call=JSON.parse(opts.body);assert.equal(call.user_id,env.WORKFLOW_COMPOSIO_USER_ID);assert.equal(call.connected_account_id,readiness.WORKFLOW_GMAIL_CONNECTION_ID);
 if(String(url).endsWith('GMAIL_GET_PROFILE'))return Response.json({successful:true,data:{emailAddress:SENDER}});
 assert(String(url).endsWith('GMAIL_SEND_EMAIL'));return Response.json({successful:true,data:{id:'fixture-mail'}});
}),true);assert.equal(gmailCalls,2);
console.log('PASS: cross-project alias mapping, exact private owned registered root/key/ACL, duplicate and mismatching aliases denied.');
console.log('PASS: distinct paired Drive project/user credentials, untouched Gmail sender credentials, partial pair fails closed, no fallback on provider rejection.');
console.log('PASS: private owner-scoped Drive named RPC, single bounded metadata lookup for existing 44-byte files, exact provider grants and owned managed-folder-only mutations; arbitrary operations and foreign accounts denied; no token or provider secret returned.');
