// Read-only, fail-closed TikTok draft capability for a *specific* operator-
// reviewed app/config and dated Composio toolkit release. This never installs
// products, grants scopes, uploads bytes, probes a write, or creates approval.
// TikTok's developer portal approval and Composio's private staging evidence
// are not exposed by a documented general-purpose developer read endpoint.
// An operator's verified, durable review must provide those exact receipts.
// https://developers.tiktok.com/docs/en/content-posting-api-get-started-upload-content
// https://docs.composio.dev/reference/api-reference/tools/getToolsByToolSlug
// https://docs.composio.dev/reference/api-reference/auth-configs/getAuthConfigsByNanoid
import {createHash} from 'node:crypto';
const API='https://backend.composio.dev/api/v3.1',MAX=256000;
const UPLOAD='TIKTOK_UPLOAD_VIDEO',STATUS='TIKTOK_FETCH_PUBLISH_STATUS';
const scopes=['user.info.basic','video.upload'];
const fail=()=>Error('TikTok approved draft capability unavailable.');
const need=x=>{if(!x)throw fail()};
const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const re=(x,r)=>typeof x==='string'&&r.test(x);
const sha=x=>re(x,/^[a-f0-9]{64}$/)&&!/^0+$/.test(x);
const dateVersion=x=>re(x,/^20\d{6}_\d{2}$/);
const sameScopes=x=>Array.isArray(x)&&x.length===scopes.length&&new Set(x).size===x.length&&scopes.every(v=>x.includes(v));
const canonical=x=>Array.isArray(x)?x.map(canonical):obj(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const digest=x=>createHash('sha256').update(JSON.stringify(canonical(x))).digest('hex');
const exact=(x,keys)=>obj(x)&&Object.keys(x).sort().join(',')===[...keys].sort().join(',');
function parameters(x){
 need(obj(x));
 // Both JSON Schema and the documented flat parameter map are accepted,
 // but the raw full input/output schemas (not just these projections) are
 // hashed against the operator-reviewed exact live metadata.
 if(x.type==='object'&&obj(x.properties)&&Array.isArray(x.required||[])){
  const required=x.required||[];
  need(new Set(required).size===required.length&&required.every(k=>typeof k==='string'&&Object.hasOwn(x.properties,k)));
  return {properties:x.properties,required};
 }
 need(!Object.hasOwn(x,'type')&&!Object.hasOwn(x,'properties')&&Object.values(x).every(obj));
 return {properties:x,required:Object.keys(x).filter(k=>x[k].required===true)};
}
const oneRequired=(p,k)=>p.required.length===1&&p.required[0]===k;
function requireUploadContract(input,output){
 const p=parameters(input),q=p.properties;
 need(oneRequired(p,'file_to_upload')&&q.publish?.type==='boolean'&&q.publish.default===false&&q.file_to_upload?.type==='object'&&q.file_to_upload?.file_uploadable===true&&q.file_to_upload.additionalProperties===false);
 const f=parameters(q.file_to_upload);
 need(exact(f.properties,['name','mimetype','s3key'])&&f.required.length===3&&Object.keys(f.properties).every(k=>f.required.includes(k)&&f.properties[k].type==='string'));
 // An exact reviewed full schema is mandatory. In the current catalog the
 // result is wrapped in {successful,data} and its data model is referenced.
 // Do not infer successful byte delivery from a publish_id alone.
 requireOutput(output,['publish_id','upload_url','upload_completed','published'],{publish_id:'string',upload_url:'string',upload_completed:'boolean',published:'boolean'});
}
function deref(root,value){
 if(!obj(value)||!re(value.$ref,/^#\/\$defs\/[A-Za-z0-9_]+$/))return value;
 return root.$defs?.[value.$ref.split('/').at(-1)];
}
function requireOutput(output,required,types){
 let data=output;
 if(output?.type==='object'&&output?.properties?.successful){
  const w=parameters(output);need(w.required.includes('successful')&&w.properties.successful.type==='boolean'&&w.required.includes('data'));
  data=deref(output,w.properties.data);
 }
 const p=parameters(data);
 need(required.every(k=>p.required.includes(k)&&(types[k]===undefined||p.properties[k]?.type===types[k])));
 return {data,p};
}
function requireStatusContract(input,output){
 const p=parameters(input);need(oneRequired(p,'publish_id')&&exact(p.properties,['publish_id'])&&p.properties.publish_id.type==='string');
 const q=requireOutput(output,['error'],{}),error=deref(output,q.p.properties.error),data=deref(output,q.p.properties.data);
 const ep=parameters(error),dp=parameters(data);
 need(ep.required.includes('code')&&ep.properties.code.type==='string'&&dp.required.includes('status')&&dp.properties.status.type==='string');
}
export function tiktokToolSchemaDigest(raw,slug,version){
 need(obj(raw)&&[UPLOAD,STATUS].includes(slug)&&dateVersion(version)&&raw.slug===slug&&raw.toolkit?.slug==='tiktok'&&raw.version===version&&raw.no_auth===false&&raw.is_deprecated===false&&obj(raw.input_parameters)&&obj(raw.output_parameters)&&raw.instant?.supported!==true);
 if(slug===UPLOAD)requireUploadContract(raw.input_parameters,raw.output_parameters);else requireStatusContract(raw.input_parameters,raw.output_parameters);
 return digest({slug,version,input:raw.input_parameters,output:raw.output_parameters,scopes:raw.scopes??null,scope_requirements:raw.scope_requirements??null});
}
export function tiktokAuthAppDigest(raw,scope){
 need(obj(raw)&&raw.id===scope.config&&raw.name==='tiktok_users'&&raw.toolkit?.slug==='tiktok'&&raw.auth_scheme==='OAUTH2'&&raw.status==='ENABLED'&&[raw.project_id].every(x=>x===undefined||x===scope.project)&&[raw.is_disabled].every(x=>x===undefined||x===false)&&typeof raw.is_composio_managed==='boolean'&&typeof raw.last_updated_at==='string'&&raw.last_updated_at.length<=64&&Number.isFinite(Date.parse(raw.last_updated_at)));
 // Managed app id or nonsecret custom app identifier only. If the service
 // redacts that identifier, there is no proof the approved app matches.
 const client=raw.is_composio_managed?raw.managed_app_id:raw.credentials?.client_id??raw.credentials?.client_key;
 need(re(client,/^[A-Za-z0-9_.:-]{1,200}$/));
 if(!raw.is_composio_managed&&raw.credentials?.client_id!==undefined&&raw.credentials?.client_key!==undefined)need(raw.credentials.client_id===raw.credentials.client_key);
 return digest(['tiktok-auth-app-v1',scope.project,scope.config,raw.is_composio_managed,client,raw.last_updated_at]);
}
async function readJson(r,url){
 need(r instanceof Response&&r.status===200&&!r.redirected&&(!r.url||r.url===url)&&r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/json'&&r.body);
 const len=r.headers.get('content-length');need(len===null||re(len,/^\d{1,9}$/)&&Number(len)<=MAX);
 const reader=r.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;need(value instanceof Uint8Array&&(n+=value.byteLength)<=MAX);raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();need(len===null||r.headers.has('content-encoding')||Number(len)===n);const d=JSON.parse(raw);need(obj(d));return d}catch{throw fail()}finally{await reader.cancel().catch(()=>{})}
}
const approvalFields=['source','project','config','app_digest','version','upload_schema_digest','status_schema_digest','product_approval_receipt','private_staging_receipt','product','mode','granted_scopes','private_staging','observed_at','expires_at'];
function approved(a,s,version,t){
 need(exact(a,approvalFields)&&a.source==='operator-reviewed-provider-evidence'&&a.project===s.project&&a.config===s.config&&a.version===version&&a.product==='content-posting-api'&&a.mode==='draft'&&sameScopes(a.granted_scopes)&&a.private_staging==='composio-managed-private-confirmed'&&['app_digest','upload_schema_digest','status_schema_digest','product_approval_receipt','private_staging_receipt'].every(k=>sha(a[k]))&&Number.isSafeInteger(a.observed_at)&&a.observed_at>0&&a.observed_at<=t&&Number.isSafeInteger(a.expires_at)&&a.expires_at>t&&a.expires_at-a.observed_at<=30*86400);
}
export function createTikTokDraftCapability({scope,version,readApproval,identityProvider,recheck,fetcher=fetch,now=()=>Math.floor(Date.now()/1000)}){
 need(scope?.platform==='tiktok'&&re(scope.project,/^pr_[A-Za-z0-9_-]{1,180}$/)&&re(scope.config,/^ac_[A-Za-z0-9_-]{1,180}$/)&&re(scope.key,/^[!-~]{17,1000}$/)&&dateVersion(version)&&typeof readApproval==='function'&&typeof identityProvider?.identity==='function'&&typeof recheck==='function'&&typeof fetcher==='function'&&typeof now==='function');
 const s=Object.freeze({...scope});
 const fresh=async link=>{const t=now();need(Number.isSafeInteger(t)&&t>0&&await recheck(link)===true);return t};
 async function get(path,link){
  await fresh(link);const url=API+path;
  const response=await fetcher(url,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),headers:{accept:'application/json','x-api-key':s.key}});
  const d=await readJson(response,url);await fresh(link);return d;
 }
 async function check(input){
  try{
   const link=Object.freeze({...input});
   let t=await fresh(link);
   need(link.platform==='tiktok'&&link.project===s.project&&link.config===s.config&&re(link.connection,/^ca_[A-Za-z0-9_-]{1,180}$/)&&link.subject===link.target&&re(link.subject,/^[A-Za-z0-9_-]{1,160}$/)&&sha(link.callback_receipt));
   const a=Object.freeze({...await readApproval(s.project,s.config)});approved(a,s,version,t);
   const app=tiktokAuthAppDigest(await get('/auth_configs/'+s.config,link),s);
   need(app===a.app_digest);
   const upload=tiktokToolSchemaDigest(await get('/tools/'+UPLOAD+'?version='+version,link),UPLOAD,version);
   const status=tiktokToolSchemaDigest(await get('/tools/'+STATUS+'?version='+version,link),STATUS,version);
   need(upload===a.upload_schema_digest&&status===a.status_schema_digest);
   const i=await identityProvider.identity(link);
   need(i?.platform==='tiktok'&&i.connection===link.connection&&i.subject===link.subject&&i.target===link.target&&i.source==='provider'&&i.authorized===true&&i.email===null&&i.email_unavailable===true&&sameScopes(i.granted_scopes));
   // Approval record replacement/revocation, config key rotation and link
   // change while reading evidence must be observed before any caller write.
   need(tiktokAuthAppDigest(await get('/auth_configs/'+s.config,link),s)===app);
   const current=await readApproval(s.project,s.config);t=await fresh(link);approved(current,s,version,t);need(digest(current)===digest(a));
   return Object.freeze({version,app_digest:app,upload_schema_digest:upload,status_schema_digest:status,approval_digest:digest(a),connection:link.connection,subject:link.subject,mode:'draft'});
  }catch{throw fail()}
 }
 return Object.freeze({check});
}
