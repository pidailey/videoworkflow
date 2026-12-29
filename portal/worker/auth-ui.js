// The browser only collects the existing private Drive auth token. The server
// resolves its current registration, sends the OTP, and alone issues sessions.
export const authMarkup=`<main class="auth-shell" id="auth">
 <section class="auth-box" aria-labelledby="form-title">
   <div class="auth-heading"><h1 id="form-title">Please provide your auth key</h1></div>
   <form id="credentials">
     <label for="auth-key">Auth key file</label>
     <input type="file" id="auth-key" accept=".subhajitkey" aria-describedby="auth-key-help" required>
     <p class="hint" id="auth-key-help">Choose auth.subhajitkey from your private Drive folder.</p>
     <button class="primary" type="submit" id="submit" disabled>Authenticate</button>
   </form>
   <form id="verification" hidden>
     <p id="verification-email" class="verification-copy"></p>
     <div id="otp-boxes" class="otp-boxes" role="group" aria-label="Six digit verification code">${Array.from({length:6},(_,i)=>'<input type="text" inputmode="numeric" id="otp-'+i+'" aria-label="Digit '+(i+1)+' of 6" autocomplete="'+(i===0?'one-time-code':'off')+'" maxlength="'+(i===0?6:1)+'" spellcheck="false" autocapitalize="off" pattern="[0-9]" required>').join('')}</div>
     <p class="hint otp-note">Expires in 10 minutes.</p>
     <a id="change-auth-key" class="otp-restart" href="/login">Use another auth key</a>
   </form>
   <p id="status" role="status" aria-live="polite"></p>
 </section>
</main>`;

export const authCss=`#auth-key{height:auto;min-height:49px;padding:8px 10px;overflow:hidden;cursor:pointer}
#auth-key::file-selector-button{font:inherit;font-size:14px;font-weight:550;color:var(--text);background:var(--surface-hi);border:1px solid var(--line-hi);border-radius:6px;padding:8px 12px;margin-right:10px;cursor:pointer}
#auth-key[aria-invalid=true]{border-color:var(--danger)}
#auth-key-help{margin:0;overflow-wrap:anywhere;line-height:1.5}
.verification-copy{text-align:center;line-height:1.6;margin:0 0 12px;color:var(--muted);overflow-wrap:anywhere}
.otp-boxes{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:clamp(5px,1.6vw,10px)}
.otp-boxes input{height:clamp(44px,14vw,58px);padding:0;text-align:center;font:600 clamp(20px,5vw,25px)/1 ui-monospace,monospace;border-radius:var(--radius);transition:border-color .16s ease,color .16s ease}
.otp-boxes.invalid input{border-color:#ee7777;color:#ee7777}
.otp-boxes.invalid{animation:otp-shake .28s ease-in-out}
@keyframes otp-shake{0%,100%{transform:translateX(0)}25%{transform:translateX(-4px)}50%{transform:translateX(4px)}75%{transform:translateX(-2px)}}
.otp-note,.otp-restart{text-align:center;margin:6px 0 0;font-size:13px}.otp-restart{justify-self:center}
@media(prefers-reduced-motion:reduce){.otp-boxes.invalid{animation:none}.otp-boxes input{transition:none}}
`;

// Stringified into the served app, so all helpers and state are local to this
// function. Token and OTP data never enter durable client storage or URLs.
export function createPortalAuth({$,request,message,onSuccess,transitionView}){
 const file=$('auth-key'),submit=$('submit'),credentials=$('credentials'),verification=$('verification'),boxes=$('otp-boxes');
 const digits=Array.from({length:6},(_,i)=>$('otp-'+i)),restart=$('change-auth-key');
 let ready=null,busy=false,selected=false,challenge=null,epoch=0,selection=0;
 const exactName='auth.subhajitkey';
 function controls(){
  file.disabled=busy;
  submit.disabled=busy||ready!==true||!selected;
  for(const input of digits)input.disabled=busy;
  restart.setAttribute('aria-disabled',String(busy));
 }
 function invalidFile(text){selected=false;file.value='';file.setAttribute('aria-invalid','true');message(text,true);controls()}
 async function deriveProof(key,salt,scheme){
  const enc=new TextEncoder();
  let bits;
  if(scheme==='sha256-token-v2')bits=await crypto.subtle.digest('SHA-256',enc.encode('Pidailey Drive token v2:'+salt+String.fromCharCode(0)+key));
  else if(scheme===undefined||scheme==='pbkdf2-sha256-600000-v1'){
   const raw=await crypto.subtle.importKey('raw',enc.encode(key),'PBKDF2',false,['deriveBits']);
   bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode('Pidailey Studio key v1:'+salt),iterations:600000},raw,256);
  }else throw Error('Unsupported auth key scheme.');
  return btoa(String.fromCharCode(...new Uint8Array(bits))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
 }
 function clearCode(){for(const input of digits)input.value='';boxes.classList.remove('invalid');for(const input of digits)input.removeAttribute('aria-invalid')}
 function reset(){
  epoch++;selection++;challenge=null;selected=false;busy=false;file.value='';file.removeAttribute('aria-invalid');clearCode();
  $('verification-email').textContent='';$('form-title').textContent='Please provide your auth key';
  document.title='Authenticate · Pidailey Workflow';credentials.hidden=false;verification.hidden=true;
  message(ready===false?'Auth token verification is not available yet. Please check back later.':'');controls();
 }
 function basicInvalid(f){
  if(!f||f.name!==exactName)return 'Choose the original auth.subhajitkey file.';
  if(!Number.isInteger(f.size)||![43,44,45].includes(f.size))return 'This auth key file has an invalid size. Choose the original auth.subhajitkey.';
  return '';
 }
 async function readKey(f){
  const problem=basicInvalid(f);if(problem)throw Error(problem);
  let raw;try{raw=await f.text()}catch{throw Error('This auth key file could not be read.')}
  // The genuine private key is 43 ASCII bytes, optionally ending in one
  // LF or CRLF. Reject all other padding, even if trimming would hide it.
  const match=/^([A-Za-z0-9_-]{43})(?:\r?\n)?$/.exec(raw);
  if(!match||match[0]!==raw||raw.length!==f.size)throw Error('This file does not contain a valid auth key.');
  return match[1];
 }
 file.onchange=async()=>{
  const at=++selection,authAt=epoch;selected=false;file.removeAttribute('aria-invalid');controls();
  const f=file.files?.[0];if(!f){message('');return}
  try{await readKey(f);if(at!==selection||authAt!==epoch)return;selected=true;message('')}
  catch(e){if(at!==selection||authAt!==epoch)return;invalidFile(e.message||'The auth key file could not be read.')}
  finally{if(at===selection&&authAt===epoch)controls()}
 };
 credentials.onsubmit=async e=>{
  e.preventDefault();if(busy||ready!==true||!selected||challenge)return;
  const at=epoch,f=file.files?.[0];busy=true;controls();message('Verifying your auth key…');
  let key='',proof='';
  try{
   key=await readKey(f);if(at!==epoch)return;
   const resolution=request('/api/auth/key/resolve',{key,filename:exactName});
   selected=false;selection++;file.value='';controls();
   const {r:resolved,j:challengeData}=await resolution;if(at!==epoch)return;
   if(!resolved.ok||challengeData?.ok!==true||!/^[A-Za-z0-9_-]{43}$/.test(challengeData.challenge||'')||!/^[a-f0-9]{64}$/i.test(challengeData.salt||'')){message(challengeData?.error||'Unable to authenticate this key.',true);return}
   proof=await deriveProof(key,challengeData.salt,challengeData.scheme);key='';if(at!==epoch)return;
   const pending=request('/api/auth/key/start',{challenge:challengeData.challenge,proof});proof='';
   const {r,j}=await pending;if(at!==epoch)return;
   if(!r.ok||j?.ok!==true||typeof j.challenge!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(j.challenge)||typeof j.email!=='string'||!j.email||j.email.length>254){message(j?.error||'Unable to authenticate this key.',true);return}
   challenge=j.challenge;credentials.hidden=true;verification.hidden=false;clearCode();
   $('form-title').textContent='Verification code';
   $('verification-email').textContent='Verification code has been sent to '+j.email+'. Please check your inbox for the six digit code.';
   message('');transitionView(verification);
  }catch(e){if(at===epoch){selected=false;file.value='';message('Unable to read or verify the auth key. Please select the file again.',true)}}
  finally{key=proof='';if(at===epoch){busy=false;controls();if(challenge)digits[0].focus()}}
 };
 function codeValue(){return digits.map(x=>x.value).join('')}
 function removeError(){boxes.classList.remove('invalid');for(const input of digits)input.removeAttribute('aria-invalid');message('')}
 function setValues(value,index){
  const clean=value.replace(/[\s-]/g,'');if(!/^[0-9]+$/.test(clean)||clean.length>6)return;
  const start=clean.length===6?0:index;
  for(let n=start;n<digits.length;n++)digits[n].value=clean[n-start]||'';
  const next=digits.findIndex(x=>!x.value);if(next>=0)digits[next].focus();
  return maybeVerify();
 }
 async function maybeVerify(){
  if(busy||!challenge||!digits.every(x=>/^[0-9]$/.test(x.value)))return;
  const at=epoch,code=codeValue();
  busy=true;controls();message('Verifying…');
  try{
   const {r,j}=await request('/api/auth/key/verify',{challenge,code});if(at!==epoch)return;
   clearCode();
   if(r.ok&&j?.ok===true){challenge=null;$('verification-email').textContent='';message('');await onSuccess();return}
   if(r.status===400){boxes.classList.add('invalid');for(const input of digits)input.setAttribute('aria-invalid','true')}
   message(j?.error||'Verification failed. Please retry.',true);
  }catch{if(at===epoch){clearCode();message('Connection interrupted. Try again.',true)}}
  finally{if(at===epoch){busy=false;controls();if(challenge)digits[0].focus()}}
 }
 digits.forEach((input,i)=>{
  input.oninput=()=>{
   if(busy)return;
   removeError();
   // Some SMS autofill implementations insert the entire code into the
   // first field. Distribute it into the individual visible digit boxes.
   const value=input.value.replace(/[^0-9]/g,'');
   if(value.length>1){input.value='';return setValues(value.slice(0,6),i)}
   input.value=value.slice(0,1);
   if(input.value&&i<5)digits[i+1].focus();
   return maybeVerify();
  };
  input.onpaste=e=>{
   e.preventDefault();if(busy)return;
   const value=e.clipboardData?.getData('text')||'',clean=value.replace(/[\s-]/g,'');
   if(!/^[0-9]{1,6}$/.test(clean))return;
   removeError();return setValues(value,i);
  };
  input.onkeydown=e=>{
   if(busy)return;
   if(e.key==='Backspace'&&!input.value&&i>0){e.preventDefault();removeError();digits[i-1].value='';digits[i-1].focus()}
   else if(e.key==='ArrowLeft'&&i>0){e.preventDefault();digits[i-1].focus()}
   else if(e.key==='ArrowRight'&&i<5){e.preventDefault();digits[i+1].focus()}
  };
  input.onfocus=()=>input.select?.();
 });
 verification.onsubmit=e=>{e.preventDefault();return maybeVerify()};
 restart.onclick=e=>{e.preventDefault();if(!busy){reset();transitionView(credentials);file.focus()}};
 async function readiness(){
  try{const {r,j}=await request('/api/readiness');ready=r.ok&&j.authToken===true}catch{ready=false}
  controls();if(!$('auth').hidden&&!challenge&&ready===false)message('Auth token verification is not available yet. Please check back later.');
 }
 return {reset,readiness};
}
