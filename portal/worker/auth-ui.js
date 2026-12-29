// The browser only collects the existing private Drive auth token. The server
// resolves its current registration, sends the OTP, and alone issues sessions.
export const authMarkup=`<main class="auth-shell" id="auth">
 <section class="auth-box" id="auth-card" aria-labelledby="form-title" data-step="1">
   <div class="auth-heading" id="auth-heading">
     <div class="auth-progress"><span class="auth-progress-track" aria-hidden="true"><span></span><span></span></span><span id="auth-step">Step 1 of 2</span></div>
     <h1 id="form-title">Please provide your auth key</h1>
   </div>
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

// Use the same black panel, line, type scale and compact controls as the
// authenticated dashboard. Scope all overrides to the public auth card.
export const authCss=`#auth{place-items:start center;padding:clamp(36px,8vh,86px) 18px 40px;text-align:left}
#auth .auth-box{width:min(100%,484px);min-width:0;background:#000;border:1px solid #2b2b2b;border-radius:11px;box-shadow:none;padding:0;text-align:left;animation:auth-card-in .28s cubic-bezier(.22,.8,.25,1) both}
#auth .auth-heading{margin:0;padding:20px 22px 17px;text-align:left;border-bottom:1px solid #303030}
#auth .auth-heading h1{font-size:25px;line-height:1.25;font-weight:620;letter-spacing:-.035em}
.auth-progress{display:flex;align-items:center;gap:9px;margin:0 0 10px;color:var(--muted);font-size:12px;font-weight:550;line-height:1.4}
.auth-progress-track{display:inline-flex;gap:3px;align-items:center;flex:none}
.auth-progress-track span{width:14px;height:3px;border-radius:2px;background:#383838;transition:background .24s ease}
.auth-progress-track span:first-child,#auth-card[data-step="2"] .auth-progress-track span:last-child{background:var(--yellow)}
#auth .auth-box form{padding:17px 22px 22px;gap:10px;align-content:start;text-align:left}
#auth .auth-box label{margin:0;color:var(--text);font-size:13px;font-weight:600;line-height:1.5}
#auth #auth-key{height:42px;min-height:42px;padding:5px 8px;overflow:hidden;cursor:pointer;font-size:13px;border-color:#414141;line-height:1.3}
#auth #auth-key:hover:not(:disabled){border-color:#777}
#auth #auth-key:focus-visible{border-color:var(--accent);outline:2px solid var(--accent);outline-offset:2px}
#auth #auth-key::file-selector-button{font:inherit;font-size:12px;font-weight:600;color:var(--text);background:#111;border:1px solid #414141;border-radius:6px;padding:6px 9px;margin-right:8px;cursor:pointer}
#auth #auth-key[aria-invalid=true]{border-color:var(--danger)}
#auth-key-help{margin:0;overflow-wrap:anywhere;font-size:13px;line-height:1.5;text-align:left}
#auth .primary{justify-self:start;min-width:0;width:auto;height:42px;min-height:42px;margin:7px 0 0;padding:10px 15px;border-radius:8px;border-color:var(--yellow);background:var(--yellow);color:#000;font-size:13px;font-weight:600;line-height:1.3;transition:background .18s ease,border-color .18s ease,transform .18s ease}
#auth .primary:hover:not(:disabled){background:var(--primary-hover);border-color:var(--primary-hover)}
#auth .primary:active:not(:disabled){transform:translateY(1px)}
#auth .verification-copy{text-align:left;line-height:1.6;margin:0 0 2px;color:var(--muted);font-size:14px;overflow-wrap:anywhere}
#auth .otp-boxes{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:clamp(5px,1.5vw,8px);width:min(100%,320px)}
#auth .otp-boxes input{height:48px;min-height:44px;padding:0;text-align:center;font:600 clamp(19px,5vw,23px)/1 ui-monospace,monospace;border:1px solid #414141;border-radius:8px;transition:border-color .16s ease,color .16s ease}
#auth .otp-boxes input:focus{border-color:var(--accent)}
#auth .otp-boxes.invalid input{border-color:#ee7777;color:#ee7777}
.otp-boxes.invalid{animation:otp-shake .28s ease-in-out}
@keyframes otp-shake{0%,100%{transform:translateX(0)}25%{transform:translateX(-4px)}50%{transform:translateX(4px)}75%{transform:translateX(-2px)}}
@keyframes auth-card-in{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:translateY(0)}}
#auth .otp-note{margin:1px 0 0;font-size:13px;text-align:left}
#auth .otp-restart{justify-self:start;display:inline-flex;align-items:center;min-height:32px;margin:0;color:var(--accent);font-size:13px;font-weight:600;text-align:left}
#auth .otp-restart[aria-disabled=true]{opacity:.5;cursor:not-allowed}
#auth #status{margin:-6px 22px 18px;padding:9px 11px;border-radius:8px;border:1px solid #303030;background:#080808;font-size:13px;text-align:left}
#auth #status[data-error=true]{color:var(--danger);border-color:#593737}
@media(max-width:760px){#auth{padding:28px 15px 32px}#auth .auth-heading{padding:18px 16px 15px}#auth .auth-heading h1{font-size:24px}#auth .auth-box form{padding:16px;gap:10px}#auth #auth-key,#auth .primary{height:44px;min-height:44px}#auth .otp-boxes input{height:44px}#auth .otp-restart{min-height:44px}#auth #status{margin:-4px 16px 16px}}
@media(prefers-reduced-motion:reduce){#auth .auth-box,.otp-boxes.invalid{animation:none}#auth .otp-boxes input,#auth .primary,.auth-progress-track span{transition:none}#auth .primary:active:not(:disabled){transform:none}}
`;

// Stringified into the served app, so all helpers and state are local to this
// function. Token and OTP data never enter durable client storage or URLs.
export function createPortalAuth({$,request,message,onSuccess,transitionView}){
 const file=$('auth-key'),submit=$('submit'),credentials=$('credentials'),verification=$('verification'),boxes=$('otp-boxes');
 const digits=Array.from({length:6},(_,i)=>$('otp-'+i)),restart=$('change-auth-key'),card=$('auth-card'),heading=$('auth-heading');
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
 // Animate only the newly revealed stage; never defer auth or focus. A
 // current-height interpolation avoids abrupt card resize on real browsers.
 function stopAuthMotion(){for(const node of [card,heading,credentials,verification])node.getAnimations?.().forEach(a=>a.cancel())}
 function cardHeight(){return card.getBoundingClientRect?.().height||0}
 function animateStage(view,direction,previousHeight){
  if(typeof matchMedia!=='function'||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  if(typeof view.animate!=='function'){transitionView(view);return}
  // Cancel old stage motion (including an unfinished return) before playing
  // the next transition. The forms remain correctly hidden throughout.
  stopAuthMotion();
  const easing='cubic-bezier(.22,.8,.25,1)',duration=260,x=direction*8;
  for(const node of [heading,view])node.animate([{opacity:.32,transform:'translateX('+x+'px)'},{opacity:1,transform:'translateX(0)'}],{duration,easing});
  const nextHeight=cardHeight();
  if(previousHeight>0&&nextHeight>0&&Math.abs(nextHeight-previousHeight)>1)card.animate([{height:previousHeight+'px'},{height:nextHeight+'px'}],{duration,easing});
 }
 function stage(step){card.setAttribute('data-step',String(step));$('auth-step').textContent='Step '+step+' of 2'}
 function clearCode(){for(const input of digits)input.value='';boxes.classList.remove('invalid');for(const input of digits)input.removeAttribute('aria-invalid')}
 function reset(){
  stopAuthMotion();stage(1);epoch++;selection++;challenge=null;selected=false;busy=false;file.value='';file.removeAttribute('aria-invalid');clearCode();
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
   const previousHeight=cardHeight();challenge=j.challenge;credentials.hidden=true;verification.hidden=false;clearCode();stage(2);
   $('form-title').textContent='Verification code';
   $('verification-email').textContent='Verification code has been sent to '+j.email+'. Please check your inbox for the six digit code.';
   message('');animateStage(verification,1,previousHeight);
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
 restart.onclick=e=>{e.preventDefault();if(!busy){const previousHeight=cardHeight();reset();animateStage(credentials,-1,previousHeight);file.focus()}};
 async function readiness(){
  try{const {r,j}=await request('/api/readiness');ready=r.ok&&j.authToken===true}catch{ready=false}
  controls();if(!$('auth').hidden&&!challenge&&ready===false)message('Auth token verification is not available yet. Please check back later.');
 }
 return {reset,readiness};
}
