import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const app=fs.readFileSync(new URL('../worker/studio-client.js',import.meta.url),'utf8');
const roles=app.slice(app.indexOf('function workflowConsoleRole()'),app.indexOf('function technicalAccounts'));
const projection=(access='drive',platform_role='owner',can_admin_users=true)=>({access,role:'full',monitorAccess:'full',platform_role,can_admin_users,capabilities:{use_workspace:true,view_technical:platform_role!=='user',manage_technical:platform_role!=='user',manage_admins:platform_role==='owner'}});
const portal=app.slice(app.indexOf('let portalAccounts='),app.indexOf('\n}',app.indexOf('function portalApprovalCard(){'))+2);
const monitor=app.slice(app.indexOf('function monitorPermissionControl('),app.indexOf('function users(){'));
const id='a'.repeat(22);
let clock=100000,current=false,rows=[],selected='none',allow=true,reply,account={id,email:'person@example.test',status:'approved',access:'full',revision:1,awaiting_key:true};
const calls=[],messages=[];
const ctx=vm.createContext({Date:{now:()=>clock},accessMode:'drive',data:projection(),appOpen:true,studioLocked:false,tab:'users',canPoll:()=>true,
 monitorModes:['full','read_only','none'],monitorModeLabel:m=>({full:'Full access',read_only:'Read-only',none:'None'})[m],monitorPermissionSnapshotCurrent:()=>current,currentMonitorPermissionRows:()=>current?rows:[],monitorPermissionsLoading:false,monitorPermissionBusy:false,pendingMonitorModes:new Map(),technicalLabel:()=>id,
 esc:x=>String(x),card:(a,b)=>a+b,pill:(a,b)=>b,render(){},toast:m=>messages.push(m),confirm:()=>allow,document:{getElementById:()=>({value:selected})},
 fetch:async(path,opts)=>{calls.push([path,opts]);if(opts.method==='POST'){let b=JSON.parse(opts.body);if(reply)return reply;account={...account,revision:account.revision+1,status:b.action==='revoke'?'revoked':'approved',access:b.access||'none'};return {ok:true,json:async()=>({ok:true,status:account.status,access:account.access,revision:account.revision})};}return {ok:true,json:async()=>({accounts:path.includes('status=pending')&&account.status!=='pending'?[]:[account],next:null,pendingCount:account.status==='pending'?1:0})};}});
ctx.securityPost=(path,body)=>ctx.fetch(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
vm.runInContext(roles+'\n'+portal+'\n'+monitor,ctx);
const run=code=>vm.runInContext(code,ctx);
await run('refreshPortalAccounts()');
let html=run('portalApprovalCard()');
assert(html.includes('Accounts'));assert(html.includes('Refresh accounts'));assert(!html.includes('Pending approvals'));assert(!html.includes('Approve account'));assert(!html.includes('Restore access'));
for(const label of ['Full access','Read-only','None','Apply access','value="full" selected','1 onboarding on this page','Awaiting key provisioning'])assert(html.includes(label),label);
assert.equal(calls[0][0],'/api/workflow-portal/users?status=all');
allow=false;selected='read_only';await run('changePortalAccess("'+id+'","access")');assert.equal(calls.length,1);
allow=true;selected='bogus';await run('changePortalAccess("'+id+'","access")');assert.equal(calls.length,1);
selected='read_only';await run('changePortalAccess("'+id+'","access")');
assert.deepEqual(JSON.parse(calls[1][1].body),{id,revision:1,action:'access',confirmed:true,access:'read_only'});
assert(run('portalApprovalCard()').includes('Awaiting key provisioning'));html=run('portalApprovalCard()');assert(html.includes('value="read_only" selected'));assert(html.includes('Apply access'));
selected='full';await run('changePortalAccess("'+id+'","access")');assert.equal(account.access,'full');
selected='none';await run('changePortalAccess("'+id+'","access")');assert.equal(account.access,'none');
await run('changePortalAccess("'+id+'","revoke")');assert.equal(account.status,'revoked');assert(run('portalApprovalCard()').includes('Restore access'));
assert.equal(JSON.parse(calls.at(-2)[1].body).access,undefined);
selected='full';await run('changePortalAccess("'+id+'","approve")');assert.equal(account.status,'approved');assert.equal(account.access,'full');assert(!run('portalApprovalCard()').includes('Restore access'));
ctx.accessMode='drive';ctx.data=projection();assert(run('portalApprovalCard()').includes('Accounts'));let n=calls.length;ctx.data.role=ctx.data.monitorAccess='read_only';assert.equal(run('portalApprovalCard()'),'');await run('changePortalAccess("'+id+'","approve")');assert.equal(calls.length,n);ctx.data.role=ctx.data.monitorAccess='none';assert.equal(run('portalApprovalCard()'),'');ctx.data.role=ctx.data.monitorAccess='full';account={...account,status:'pending',access:'none'};clock+=31000;await run('refreshPortalAccounts()');assert.equal(calls.length,n+1);assert(run('portalApprovalCard()').includes('1 onboarding on this page'));
ctx.accessMode='drive';ctx.data=projection();account={...account,status:'approved',access:'invalid'};await run('refreshPortalAccounts(null,true)');assert(run('portalApprovalCard()').includes('Invalid portal account list'));
account={...account,status:'pending',access:'full'};await run('refreshPortalAccounts(null,true)');assert(run('portalApprovalCard()').includes('Invalid portal account list'));
// Full technical privilege is not the server-proven Workflow owner capability.
let deniedAt=calls.length;for(const [mode,capability] of [['owner',false],['drive',false],['drive',undefined],['drive','true'],['drive',1]]){ctx.accessMode=mode;ctx.data=projection(mode,mode==='owner'?'admin':'owner',capability);if(capability===undefined)delete ctx.data.can_admin_users;assert.equal(run('portalApprovalCard()'),'');await run('refreshPortalAccounts(null,true)');await run('changePortalAccess(\"'+id+'\",\"approve\")');assert.equal(calls.length,deniedAt,'a Full nonowner/master must not read or mutate users')}
ctx.accessMode='drive';for(const role of ['user','admin']){ctx.data=projection('drive',role,true);assert.equal(run('portalApprovalCard()'),'');await run('refreshPortalAccounts(null,true)');await run('changePortalAccess("'+id+'","approve")');assert.equal(calls.length,deniedAt,'platform role independently denies admin actions even with forged-looking client capability')};ctx.data=projection();
account={...account,status:'approved',access:'full',protected:true,awaiting_key:false};await run('refreshPortalAccounts(null,true)');html=run('portalApprovalCard()');assert(html.includes('Workflow owner · protected'));assert(!html.includes('data-portal-action'));deniedAt=calls.length;await run('changePortalAccess(\"'+id+'\",\"revoke\")');assert.equal(calls.length,deniedAt,'protected owner cannot be revoked');
account={...account,status:'pending',access:'none',protected:false,awaiting_key:true};await run('refreshPortalAccounts(null,true)');html=run('portalApprovalCard()');assert(html.includes('Awaiting key provisioning'));assert(!html.includes('Approve account'));assert(!html.includes('Restore access'));deniedAt=calls.length;selected='full';await run('changePortalAccess("'+id+'","approve")');assert.equal(calls.length,deniedAt,'legacy pending cannot be manually accepted');
account={...account,status:'approved',access:'full',awaiting_key:false,awaiting_verification:true};await run('refreshPortalAccounts(null,true)');html=run('portalApprovalCard()');assert(html.includes('Key ready · sign-in required'));assert(!html.includes('Awaiting key provisioning'));assert(!html.includes('>Active<'));
let stale=run('monitorPermissionControl("'+id+'")');assert(stale.includes('disabled'));assert(stale.includes('Unverified'));assert(!stale.includes('data-monitor-apply'));for(const s of ['Full access','Read-only','None'])assert(stale.includes(s));
current=true;rows=[{profile:id,mode:'read_only'}];assert(run('monitorPermissionControl("'+id+'")').includes('data-monitor-apply'));
ctx.data.role=ctx.data.monitorAccess='read_only';assert(!run('monitorPermissionControl("'+id+'")').includes('<select'));
ctx.data.role=ctx.data.monitorAccess='none';assert.equal(run('monitorPermissionControl("'+id+'")'),'');
console.log('Server-proven Workflow owner only: automatic Full onboarding and awaiting verification, protected owner, Full non-owner/master denial, onboarding status/refresh, and separate technical selector tests passed');
