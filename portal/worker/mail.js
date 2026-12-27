// Only the fixed, verified Gmail connection may send a fixed OTP template.
// Production credentials are server-side bindings; never log provider output.
export const SENDER='youtube.pidailey@gmail.com';
export function mailReady(env){return !!(typeof env.WORKFLOW_COMPOSIO_API_KEY==='string'&&env.WORKFLOW_COMPOSIO_API_KEY&&typeof env.WORKFLOW_COMPOSIO_USER_ID==='string'&&env.WORKFLOW_COMPOSIO_USER_ID&&typeof env.WORKFLOW_GMAIL_CONNECTION_ID==='string'&&env.WORKFLOW_GMAIL_CONNECTION_ID)}
async function execute(env,slug,args,fetcher){
 const r=await fetcher('https://backend.composio.dev/api/v3.1/tools/execute/'+slug,{method:'POST',headers:{'content-type':'application/json','x-api-key':env.WORKFLOW_COMPOSIO_API_KEY},body:JSON.stringify({user_id:env.WORKFLOW_COMPOSIO_USER_ID,connected_account_id:env.WORKFLOW_GMAIL_CONNECTION_ID,arguments:args}),signal:AbortSignal.timeout(10000),redirect:'error'});
 if(!r.ok)throw Error('Email delivery unavailable');
 const raw=await r.text();if(raw.length>65536)throw Error('Email response unavailable');
 const result=JSON.parse(raw);if(result.successful!==true||result.error)throw Error('Email delivery unavailable');return result.data;
}
export async function sendCode(env,email,code,purpose,fetcher=fetch){
 if(!mailReady(env)||!/^\d{6}$/.test(code)||!['signup','login'].includes(purpose))throw Error('Email delivery unavailable');
 const profile=await execute(env,'GMAIL_GET_PROFILE',{user_id:'me'},fetcher);
 if(profile?.emailAddress!==SENDER)throw Error('Sender identity not verified');
 const action=purpose==='signup'?'registration':'sign-in';
 const sent=await execute(env,'GMAIL_SEND_EMAIL',{recipient_email:email,subject:'Pidailey Workflow verification code',body:'Your Pidailey Workflow '+action+' code is: '+code+'\n\nIt expires in 10 minutes. If you did not request this code, ignore this email. Do not share the code. Account access requires owner approval.',is_html:false,user_id:'me',from_email:SENDER,include_signature:false},fetcher);
 if(typeof sent?.id!=='string'||!sent.id)throw Error('Delivery acknowledgement unavailable');return true;
}
