// Only the fixed, verified Gmail connection may send a fixed OTP template.
// Production credentials are server-side bindings; never log provider output.
export const SENDER='youtube.pidailey@gmail.com';
export function mailReady(env){return !!(typeof env.WORKFLOW_COMPOSIO_API_KEY==='string'&&env.WORKFLOW_COMPOSIO_API_KEY&&typeof env.WORKFLOW_COMPOSIO_USER_ID==='string'&&env.WORKFLOW_COMPOSIO_USER_ID&&typeof env.WORKFLOW_GMAIL_CONNECTION_ID==='string'&&env.WORKFLOW_GMAIL_CONNECTION_ID)}
async function execute(env,slug,args,fetcher){
 const r=await fetcher('https://backend.composio.dev/api/v3.1/tools/execute/'+slug,{method:'POST',headers:{'content-type':'application/json','x-api-key':env.WORKFLOW_COMPOSIO_API_KEY},body:JSON.stringify({user_id:env.WORKFLOW_COMPOSIO_USER_ID,connected_account_id:env.WORKFLOW_GMAIL_CONNECTION_ID,arguments:args}),signal:AbortSignal.timeout(10000),redirect:'error'});
 if(!r.ok)throw Error('Email delivery unavailable');
 // Bound the actual provider response bytes before buffering; an oversized
 // or malformed upstream must not exhaust a Worker's memory while signing in.
 const reader=r.body?.getReader();if(!reader)throw Error('Email response unavailable');
 let size=0,parts=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;if((size+=value.byteLength)>65536)throw Error('Email response unavailable');parts.push(value)}}finally{await reader.cancel().catch(()=>{})}
 const bytes=new Uint8Array(size);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.byteLength}
 const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 const result=JSON.parse(raw);if(result.successful!==true||result.error)throw Error('Email delivery unavailable');return result.data;
}
// Only fixed URLs and whitelisted purpose text are interpolated. The code is
// validated as a six-digit string before reaching this markup.
function verificationHtml(code){
 const action='sign-in';
 const heading='Sign in to Pidailey Workflow';
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>Pidailey Workflow verification code</title></head>
<body style="margin:0;padding:0;background-color:#000000;color:#f5f5f5;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#000000" style="background-color:#000000;width:100%"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#000000" style="width:100%;max-width:580px;background-color:#000000;border:1px solid #383838;border-radius:14px;overflow:hidden">
<tr><td bgcolor="#000000" style="padding:23px 24px;color:#ffffff">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td valign="middle" style="padding-right:11px"><img src="https://workflow.pidailey.workers.dev/brand.png" alt="" width="29" height="32" style="display:block;border:0;outline:none"></td><td valign="middle" style="font-size:19px;line-height:1.2;font-weight:bold;letter-spacing:-.35px;color:#ffffff">Pidailey Workflow</td></tr></table>
</td></tr>
<tr><td height="3" bgcolor="#ffdf42" style="height:3px;background-color:#ffdf42;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:27px 24px 24px">
<p style="margin:0 0 10px;font-weight:bold;font-size:12px;line-height:1.5;letter-spacing:1.2px;text-transform:uppercase;color:#b5b5b5">Account security</p>
<h1 style="margin:0 0 14px;color:#ffffff;font-size:26px;line-height:1.3;font-weight:bold;letter-spacing:-.4px">${heading}</h1>
<p style="margin:0 0 20px;color:#d1d1d1;font-size:15px;line-height:1.65">Enter this one-time code in Pidailey Workflow to complete your ${action}.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#0a0a0a" style="width:100%;background-color:#0a0a0a;border:1px solid #3b3b3b;border-radius:9px"><tr><td align="center" style="padding:19px 10px 20px">
<p style="margin:0 0 10px;color:#b8b8b8;font-size:13px;font-weight:bold;line-height:1.5">Verification code</p>
<p aria-label="Your Pidailey Workflow ${action} code is: ${code}" style="margin:0;color:#ffdf42;font-family:Consolas,'Courier New',monospace;font-size:34px;font-weight:bold;letter-spacing:6px;line-height:1.35;white-space:nowrap">${code}</p>
<p style="margin:11px 0 0;color:#b8b8b8;font-size:12px;line-height:1.5">Expires in 10 minutes</p>
</td></tr></table>
<p style="margin:22px 0 0;color:#d1d1d1;font-size:14px;line-height:1.65">If you did not request this code, ignore this email. Do not share the code. Account access requires an active registered Drive account and verification code.</p>
</td></tr>
<tr><td bgcolor="#000000" style="padding:16px 24px;border-top:1px solid #383838;color:#a5a5a5;font-size:12px;line-height:1.6">Pidailey Workflow &middot; Account-specific security notification</td></tr>
</table></td></tr></table>
</body></html>`;
}
export async function sendCode(env,email,code,purpose,fetcher=fetch){
 if(!mailReady(env)||typeof code!=='string'||!/^\d{6}$/.test(code)||purpose!=='login')throw Error('Email delivery unavailable');
 const profile=await execute(env,'GMAIL_GET_PROFILE',{user_id:'me'},fetcher);
 if(profile?.emailAddress!==SENDER)throw Error('Sender identity not verified');
 const sent=await execute(env,'GMAIL_SEND_EMAIL',{recipient_email:email,subject:'Pidailey Workflow verification code',body:verificationHtml(code),is_html:true,user_id:'me',from_email:SENDER,include_signature:false},fetcher);
 if(typeof sent?.id!=='string'||!sent.id)throw Error('Delivery acknowledgement unavailable');return true;
}
