import {HOOK_URL} from './composio-drive-webhook.js';
const E=new TextEncoder(), D=new TextDecoder('utf-8',{fatal:true});
const base64=b=>btoa(String.fromCharCode(...new Uint8Array(b)));
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const same=(a,b)=>a.length===b.length&&Array.from(a).reduce((n,x,i)=>n|(x^b[i]),0)===0;
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
// Derived key is domain-separated. Secret authenticated against exact provider
// project, config, user and fixed endpoint; changing them cannot silently reuse
// an obsolete secret. Never log/return plaintext to browser or public caller.
export function sealedHookStorage(db,authSecret,config){
 if(typeof authSecret!=='string'||authSecret.length<32||!config||![config.projectId,config.authConfig,config.userId].every(x=>typeof x==='string'&&x.length>0&&x.length<=200))throw Error('Hook storage unavailable');
 const aad=E.encode(JSON.stringify(['pidailey-composio-drive-webhook-binding-v1',config.projectId,config.authConfig,config.userId,config.keyBinding??'',HOOK_URL]));
 const material=crypto.subtle.importKey('raw',E.encode(authSecret),'HKDF',false,['deriveKey']);
 const key=async()=>crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:E.encode('pidailey-composio-drive-webhook-seal-v1'),info:aad},await material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 const binding=crypto.subtle.digest('SHA-256',aad).then(hex);
 async function load(){const row=await db.prepare('SELECT binding_hash,iv,ciphertext FROM workflow_drive_hook_secret WHERE id=1').first();if(!row)return null;if(row.binding_hash!==await binding)throw Error('Hook storage unavailable');
  try{const iv=bytes(row.iv),cipher=bytes(row.ciphertext);if(iv.length!==12||cipher.length<32||cipher.length>8192)throw Error();const plaintext=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},await key(),cipher);const secret=D.decode(plaintext);if(secret.length<16||secret.length>2048)throw Error();return secret}catch{throw Error('Hook storage unavailable')}
 }
 async function persistSecret(secret){if(typeof secret!=='string'||secret.length<16||secret.length>2048)throw Error('Hook storage unavailable');const prior=await load();if(prior!==null){if(!same(E.encode(prior),E.encode(secret)))throw Error('Hook secret rotation requires authorization');return}
  const iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},await key(),E.encode(secret));
  const c=base64(cipher);if(c.length>4096)throw Error('Hook storage unavailable');await db.prepare('INSERT OR IGNORE INTO workflow_drive_hook_secret(id,binding_hash,iv,ciphertext) VALUES(1,?,?,?)').bind(await binding,base64(iv),c).run();const stored=await load();if(stored===null||!same(E.encode(stored),E.encode(secret)))throw Error('Hook secret persistence not verified');
 }
 return {load,persistSecret,bindingHash:()=>binding};
}
