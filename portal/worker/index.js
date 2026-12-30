export {WorkflowDriveProvider} from './drive-provider.js';
export {ServerStorageBootstrap} from './server-storage-bootstrap-entry.js';
import {bootstrapDriveEnrollmentHook} from './drive-provider.js';
import {monitoredFetch} from './monitoring.js';
import {HOOK_PATH,handleDriveHook,runDriveWake,pruneDriveHook} from './drive-hook-runtime.js';
import {resolveKey,begin,verify,beginEmail,verifyEmail,logout,workspace,resources,apiMonitor,uptimeMonitor,prune,json,authTokenReady,emailCodeReady} from './auth.js';
import {agentIcon} from './agent-icons.js';
import {googleSansAsset} from './google-sans.js';
import {profile,avatar} from './profile.js';
import {portalCreatorAvatar} from './run-creators.js';
import {portalPipelines} from './universal-pipelines.js';
import {uploadWorkspace} from './upload-workspace.js';
import {socialLinkConfigured,socialLinkWorkspace} from './social-link-workspace.js';
import {socialUploadWorkspace} from './social-upload-workspace.js';
import {socialOAuthCallbackPage,socialOAuthCallbackScript,socialOAuthCallbackCss} from './social-oauth-ui.js';
import {visualQuality} from './visual-quality.js';
import {assignmentPlan,portalManualAssignment} from './assignment-plan.js';
import {accountAdmin} from './account-admin.js';
import {page,css,client,brandPng} from './page.js';
import {createHash} from 'node:crypto';
import {HEIF_LIBRARY_SHA256,HEIF_LIBRARY_SOURCE,HEIF_LICENSE_NOTICE} from './avatar-heif-vendor.js';
import {avatarHeifWorkerSource} from './avatar-heif-worker.js';
import {visitPage,visitAsset} from './visit-analytics.js';
const security={'cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-frame-options':'DENY','content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; worker-src 'self'; img-src 'self' data:; form-action 'self'; frame-src https://drive.google.com; frame-ancestors 'none'; base-uri 'none'",'permissions-policy':'camera=(), microphone=(), geolocation=()'};
// These two static assets contain no account data. Pin their URLs to the exact
// content so a newly deployed HTML page never mixes old scripts or styles.
const asset=(name,body,type)=>({name,body,type,hash:createHash('sha256').update(body).digest('hex')});
const styleAsset=asset('style.css',css,'text/css;charset=utf-8'),appAsset=asset('app.js',client,'application/javascript;charset=utf-8');
function assetPath(a){return '/assets/'+a.hash+'/'+a.name}
// The decoder's public library URL is pinned to its verified upstream bytes.
const heifLibrary={name:'avatar-heif-lib.js',body:HEIF_LIBRARY_SOURCE,type:'application/javascript;charset=utf-8',hash:HEIF_LIBRARY_SHA256};
const heifWorker=asset('avatar-heif-worker.js',avatarHeifWorkerSource(assetPath(heifLibrary)),'application/javascript;charset=utf-8');
const heifLicense=asset('avatar-heif-license.txt',HEIF_LICENSE_NOTICE,'text/plain;charset=utf-8');
function decoderAsset(req,a,immutable=false){const r=publicAsset(req,a,immutable);const h=new Headers(r.headers);h.set('content-security-policy',"default-src 'none'; script-src 'self'; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'");return new Response(r.body,{status:r.status,headers:h})}

function portalPage(html){return html.replace('href="/style.css"','href="'+assetPath(styleAsset)+'"').replace('src="/app.js"','src="'+assetPath(appAsset)+'"')}
function publicAsset(req,a,immutable){const etag='"'+a.hash+'"',headers={...security,'content-type':a.type,'cache-control':immutable?'public,max-age=31536000,immutable':'public,max-age=0,must-revalidate',etag};return req.headers.get('if-none-match')===etag?new Response(null,{status:304,headers}):new Response(a.body,{headers})}
async function handleRequest(req,env,ctx){try{const u=new URL(req.url),p=u.pathname,m=req.method;if(env.WORKFLOW_ORIGIN&&u.origin!==env.WORKFLOW_ORIGIN)return json({error:'Not found'},404);if(p==='/healthz'){if(u.origin!==(env.WORKFLOW_ORIGIN||'https://workflow.pidailey.workers.dev')||req.url!==u.origin+'/healthz'||!['GET','HEAD'].includes(m))return json({error:'Not found'},404);return new Response(m==='HEAD'?null:'ok',{status:200,headers:{...security,'content-type':'text/plain;charset=utf-8'}})}if(p===HOOK_PATH)return await handleDriveHook(req,env,ctx);if(p==='/api/social-link/callback'||p==='/social-link-callback.css'||p==='/social-link-callback.js'){
 if(!socialLinkConfigured(env)||m!=='GET'||u.hash)return json({error:'Not found'},404);
 if(p==='/api/social-link/callback'){if(u.search.length>8192)return json({error:'Not found'},404);return new Response(socialOAuthCallbackPage,{headers:{...security,'content-type':'text/html;charset=utf-8'}})}
 if(u.search)return json({error:'Not found'},404);
 return new Response(p.endsWith('.js')?socialOAuthCallbackScript:socialOAuthCallbackCss,{headers:{...security,'content-type':p.endsWith('.js')?'application/javascript;charset=utf-8':'text/css;charset=utf-8'}})
}if(p.startsWith('/api/social-link/'))return await socialLinkWorkspace(req,env);if(p.startsWith('/api/social-upload/'))return await socialUploadWorkspace(req,env);const analytics=visitAsset(req,'workflow',security);if(analytics)return analytics;if(p.startsWith('/fonts/'))return googleSansAsset(req)||json({error:'Not found'},404);if(p.startsWith('/agent-icons/'))return !u.search?agentIcon(m,p)||json({error:'Not found'},404):json({error:'Not found'},404);if(p.startsWith('/api/run-creator/'))return await portalCreatorAvatar(req,env);if(p==='/api/run-handoff'||p==='/api/run-lifecycle'||p==='/api/pipelines'||p.startsWith('/api/pipelines/'))return await portalPipelines(req,env);if(p==='/api/upload'||p==='/api/upload/metadata'||p==='/api/upload/media')return await uploadWorkspace(req,env);if(p==='/api/visual-quality')return await visualQuality(req,env);if(p==='/api/users')return await accountAdmin(req,env);if(p==='/api/manual-assignment')return await portalManualAssignment(req,env);if(['/api/assignment-plan','/api/assignment-blueprint'].includes(p))return await assignmentPlan(req,env);if((u.search&&!(m==='GET'&&(p==='/api/profile/avatar'&&/^\?v=\d{1,16}$/.test(u.search))))||u.hash)return json({error:'Not found'},404);if(m==='GET'&&['/','/login'].includes(p))return visitPage(req,'workflow',portalPage(page),{...security,'content-type':'text/html;charset=utf-8'});if(m==='GET'&&p==='/brand.png')return new Response(Uint8Array.from(atob(brandPng.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(brandPng.length/4)*4,'=')),c=>c.charCodeAt(0)),{headers:{'content-type':'image/png','cache-control':'public,max-age=3600','x-content-type-options':'nosniff'}});if(m==='GET'&&(p===assetPath(styleAsset)||p==='/style.css'))return publicAsset(req,styleAsset,p!== '/style.css');if(m==='GET'&&(p===assetPath(appAsset)||p==='/app.js'))return publicAsset(req,appAsset,p!=='/app.js');if(m==='GET'&&p===assetPath(heifLibrary))return decoderAsset(req,heifLibrary,true);if(m==='GET'&&p==='/avatar-heif-worker.js')return decoderAsset(req,heifWorker);if(m==='GET'&&p==='/avatar-heif-license.txt')return decoderAsset(req,heifLicense);if(m==='GET'&&p==='/api/readiness')return json({authToken:authTokenReady(env),emailCode:emailCodeReady(env)});if(m==='GET'&&p==='/api/workspace')return await workspace(req,env);if(['GET','POST'].includes(m)&&p==='/api/profile')return await profile(req,env);if(['GET','POST','DELETE'].includes(m)&&p==='/api/profile/avatar')return await avatar(req,env);if(m==='GET'&&p==='/api/resources')return await resources(req,env);if(m==='GET'&&p==='/api/api-monitor')return await apiMonitor(req,env);if(m==='GET'&&p==='/api/uptime-monitor')return await uptimeMonitor(req,env);if(m==='POST'&&p==='/api/auth/email/start')return await beginEmail(req,env,ctx);if(m==='POST'&&p==='/api/auth/email/verify')return await verifyEmail(req,env,ctx);if(m==='POST'&&p==='/api/auth/key/resolve')return await resolveKey(req,env);if(m==='POST'&&p==='/api/auth/key/start')return await begin(req,env,ctx);if(m==='POST'&&p==='/api/auth/key/verify')return await verify(req,env,ctx);if(m==='POST'&&p==='/api/auth/logout')return await logout(req,env);return json({error:'Not found'},404)}catch{return json({error:'Workflow temporarily unavailable.'},503)}}

export default {
 async fetch(req,env,ctx){return ['/healthz','/api/social-link/callback','/api/social-link/complete'].includes(new URL(req.url).pathname)?handleRequest(req,env,ctx):monitoredFetch(handleRequest,req,env,ctx)},
 async scheduled(_,env,ctx){ctx.waitUntil((async()=>{await prune(env);await pruneDriveHook(env);await bootstrapDriveEnrollmentHook(env);await runDriveWake(env)})())}};
