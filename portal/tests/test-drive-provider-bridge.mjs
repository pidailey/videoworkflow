import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {listDriveAccounts,keyMetadata,driveOperation,WorkflowDriveProvider} from '../worker/drive-provider.js';
import {privateDriveAccounts,readWorkflowKeyMetadata} from '../../console/worker/native-sync.js';
const sha=x=>createHash('sha256').update(x).digest('hex'),md5=x=>createHash('md5').update(x).digest('hex');
const env={WORKFLOW_COMPOSIO_API_KEY:'fixture-not-real-credential',WORKFLOW_COMPOSIO_USER_ID:'fixture-owner'};
const profile='googledrive_fixture',account={id:'fixture-connection',word_id:profile},email='fixture@example.test';
const token='a'.repeat(43),folder='root-folder',key='key-file',runFolder='managed-run';
const root={id:folder,name:'subhajit-workflow',mimeType:'application/vnd.google-apps.folder',ownedByMe:true,shared:false,trashed:false,parents:['my-drive']};
const item={id:runFolder,name:'my-run',description:'Pidailey managed run video/my-run '+'a'.repeat(32),mimeType:root.mimeType,ownedByMe:true,shared:false,trashed:false,parents:[folder]};
const keyFile={id:key,name:'auth.subhajitkey',mimeType:'application/octet-stream',ownedByMe:true,shared:false,trashed:false,parents:[folder],size:'44',sha256Checksum:sha(token+'\n'),md5Checksum:md5(token+'\n')};
const registrations=[{profile,email,folder_id:folder,key_file_id:key}];
let alien=false,badIdentity=false,badRoot=false,badMarker=false,writes=0,reads=0,listed=0;
const fetcher=async(url,opts)=>{
 const u=new URL(url);assert.equal(u.origin,'https://backend.composio.dev');assert.equal(opts.headers['x-api-key'],env.WORKFLOW_COMPOSIO_API_KEY);
 if(u.pathname==='/api/v3/connected_accounts'){
  listed++;assert.equal(u.searchParams.get('user_ids'),env.WORKFLOW_COMPOSIO_USER_ID);assert.equal(u.searchParams.get('toolkit_slugs'),'googledrive');assert.equal(u.searchParams.get('account_type'),'PRIVATE');
  return Response.json({items:[{...account,user_id:alien?'different-owner':env.WORKFLOW_COMPOSIO_USER_ID,status:'ACTIVE',account_type:'PRIVATE',toolkit:{slug:'googledrive'}}]});
 }
 const body=JSON.parse(opts.body);assert.equal(body.user_id,env.WORKFLOW_COMPOSIO_USER_ID);assert.equal(body.connected_account_id,account.id);
 const tool=u.pathname.split('/').at(-1),args=body.arguments;let data={};
 if(tool==='GOOGLEDRIVE_GET_ABOUT'){reads++;data={user:{emailAddress:badIdentity?'other@example.test':email},secret:'ignored'}}
 else if(tool==='GOOGLEDRIVE_GET_FILE_METADATA'){reads++;data=args.fileId===key?keyFile:args.fileId===folder?{...root,name:badRoot?'not-managed':root.name}:args.fileId===runFolder?{...item,description:badMarker?'not-managed':item.description}:{};data={...data,private_response:'must not leak'}}
 else if(tool==='GOOGLEDRIVE_LIST_PERMISSIONS'){reads++;data={permissions:[{type:'user',role:'owner',emailAddress:email}],private_response:'hidden'}}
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
console.log('PASS: private owner-scoped Drive named RPC, single bounded metadata lookup for existing 44-byte files, exact provider grants and owned managed-folder-only mutations; arbitrary operations and foreign accounts denied; no token or provider secret returned.');
