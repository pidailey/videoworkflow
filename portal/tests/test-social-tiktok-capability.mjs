// Read-only capability check using synthetic provider schema and approval.
// Neither tool execution nor any provider app is accessed by this test.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createTikTokDraftCapability,tiktokToolSchemaDigest,tiktokAuthAppDigest} from '../worker/social-tiktok-capability.js';
const t=1800000000,version='20261228_00',scope={platform:'tiktok',project:'pr_test',config:'ac_test',key:'synthetic-project-key-1234567'},link={platform:'tiktok',project:scope.project,config:scope.config,connection:'ca_test',subject:'open-id',target:'open-id',callback_receipt:'f'.repeat(64)};
const string={type:'string'},bool={type:'boolean'};
const schema=(properties,required=Object.keys(properties),extra={})=>({type:'object',properties,required,...extra});
const metadata=(slug,input,output)=>({slug,toolkit:{slug:'tiktok'},version,no_auth:false,is_deprecated:false,input_parameters:input,output_parameters:output});
const wrap=(dataName,defs)=>schema({data:{$ref:'#/$defs/'+dataName},successful:bool,error:string},['data','successful'],{$defs:defs});
function fixture(){
 const upload=metadata('TIKTOK_UPLOAD_VIDEO',schema({file_to_upload:schema({name:string,mimetype:string,s3key:string},['name','mimetype','s3key'],{file_uploadable:true,additionalProperties:false}),publish:{...bool,default:false},caption:string},['file_to_upload']),wrap('Result',{Result:schema({publish_id:string,upload_url:string,upload_completed:bool,published:bool})}));
 const status=metadata('TIKTOK_FETCH_PUBLISH_STATUS',schema({publish_id:string}),wrap('Response',{Response:schema({data:{$ref:'#/$defs/Data'},error:{$ref:'#/$defs/Error'}},['error']),Data:schema({status:string}),Error:schema({code:string,message:string,log_id:string})}));
 const auth={id:scope.config,name:'tiktok_users',toolkit:{slug:'tiktok'},status:'ENABLED',auth_scheme:'OAUTH2',is_composio_managed:true,managed_app_id:'approved-app',last_updated_at:new Date(t*1000).toISOString(),credentials:{client_secret:'never-expose'}};
 const evidence={source:'operator-reviewed-provider-evidence',project:scope.project,config:scope.config,app_digest:tiktokAuthAppDigest(auth,scope),version,upload_schema_digest:tiktokToolSchemaDigest(upload,upload.slug,version),status_schema_digest:tiktokToolSchemaDigest(status,status.slug,version),product_approval_receipt:'a'.repeat(64),private_staging_receipt:'b'.repeat(64),product:'content-posting-api',mode:'draft',granted_scopes:['user.info.basic','video.upload'],private_staging:'composio-managed-private-confirmed',observed_at:t-1,expires_at:t+100};
 const identity={platform:'tiktok',connection:link.connection,subject:link.subject,target:link.target,source:'provider',authorized:true,email:null,email_unavailable:true,granted_scopes:['user.info.basic','video.upload']};
 const calls=[],state={current:true,change:null};
 const options={scope,version,readApproval:async()=>evidence,identityProvider:{identity:async l=>{assert.deepEqual(l,link);return identity}},recheck:async()=>state.current,now:()=>t,fetcher:async(url,init)=>{
  const u=new URL(url);assert.equal(u.origin,'https://backend.composio.dev');assert.equal(init.method,'GET');assert.equal(init.headers['x-api-key'],scope.key);assert.equal(init.redirect,'error');
  assert.equal(init.body,undefined);const kind=u.pathname==='/api/v3.1/auth_configs/ac_test'?'auth':u.pathname==='/api/v3.1/tools/TIKTOK_UPLOAD_VIDEO'?'upload':u.pathname==='/api/v3.1/tools/TIKTOK_FETCH_PUBLISH_STATUS'?'status':null;assert.ok(kind);
  if(kind!=='auth')assert.equal(u.searchParams.get('version'),version);
  calls.push(kind);state.change?.(kind,auth,upload,status,evidence,identity,state,calls);
  return Response.json({auth,upload,status}[kind]);
 }};
 return {upload,status,auth,evidence,identity,calls,options,state,get provider(){return createTikTokDraftCapability(options)}};
}
const denied=p=>assert.rejects(p,{message:'TikTok approved draft capability unavailable.'});
test('exact dated toolkit schemas, approved app identity, scopes and private staging proof',async()=>{
 const f=fixture(),e=await f.provider.check(link);
 assert.deepEqual(f.calls,['auth','upload','status','auth']);assert.equal(e.connection,link.connection);assert.equal(e.mode,'draft');assert.equal(e.version,version);
 assert(!JSON.stringify(e).includes('never-expose')&&!JSON.stringify(e).includes('approved-app'));
});
test('provider product/staging approval or config/schema changes fail closed',async()=>{
 for(const patch of [
  f=>f.evidence.source='local-flag',f=>f.evidence.private_staging='public',f=>f.evidence.expires_at=t,
  f=>f.evidence.project='pr_other',f=>f.evidence.product_approval_receipt='0'.repeat(64),
  f=>f.auth.status='DISABLED',f=>f.auth.managed_app_id='other-app',f=>f.auth.last_updated_at=new Date((t+1)*1000).toISOString(),
  f=>f.upload.version='20261229_00',f=>f.upload.is_deprecated=true,f=>f.upload.no_auth=true,
  f=>f.upload.input_parameters.properties.publish.default=true,
  f=>f.upload.input_parameters.properties.file_to_upload.file_uploadable=false,
  f=>f.upload.output_parameters.$defs.Result.required.splice(2,1),
  f=>f.upload.input_parameters.properties.caption.maxLength=900,
  f=>f.status.input_parameters.properties.other=string,
  f=>f.status.output_parameters.$defs.Error.required=['message'],
  f=>f.identity.granted_scopes=['user.info.basic','video.upload','video.publish'],
  f=>f.identity.subject='other',
 ]){const f=fixture();patch(f);await denied(f.provider.check(link))}
 const f=fixture();await denied(f.provider.check({...link,connection:'invalid'}));assert.deepEqual(f.calls,[]);
});
test('race in approval identity, provider config, current creator re-check',async()=>{
 for(const change of [
  (kind,auth,upload,status,a,i,state,calls)=>{if(kind==='status')auth.managed_app_id='different'},
  (kind,auth,upload,status,a,i,state,calls)=>{if(kind==='status')a.private_staging_receipt='c'.repeat(64)},
  (kind,auth,upload,status,a,i,state,calls)=>{if(kind==='status')state.current=false},
 ]){const f=fixture();f.state.change=change;await denied(f.provider.check(link))}
});
