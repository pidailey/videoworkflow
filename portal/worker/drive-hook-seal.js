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
 const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{3,200}$/.test(id);
 const validSecret=secret=>typeof secret==='string'&&secret.length>=16&&secret.length<=2048;
 const receiptPrefix='composio-subscription-receipt-v1:';
 async function read(){const row=await db.prepare('SELECT binding_hash,iv,ciphertext FROM workflow_drive_hook_secret WHERE id=1').first();if(!row)return null;if(row.binding_hash!==await binding)throw Error('Hook storage unavailable');
  try{const iv=bytes(row.iv),cipher=bytes(row.ciphertext);if(iv.length!==12||cipher.length<32||cipher.length>8192)throw Error();const plaintext=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},await key(),cipher);const value=D.decode(plaintext);const receipt=value.startsWith(receiptPrefix)?JSON.parse(value.slice(receiptPrefix.length)):{id:null,secret:value};if(!validSecret(receipt.secret)||(receipt.id!==null&&!validId(receipt.id)))throw Error();return {row,receipt}}catch{throw Error('Hook storage unavailable')}
 }
 async function loadReceipt(){return (await read())?.receipt??null}
 async function load(){return (await loadReceipt())?.secret??null}
 async function save(secret,id=null){if(!validSecret(secret)||id!==null&&!validId(id))throw Error('Hook storage unavailable');
  const prior=await read();
  if(prior){if(!same(E.encode(prior.receipt.secret),E.encode(secret))||id!==null&&prior.receipt.id!==null&&prior.receipt.id!==id)throw Error('Hook secret rotation requires authorization');if(id===null||prior.receipt.id===id)return}
  const value=id===null?secret:receiptPrefix+JSON.stringify({id,secret});
  const iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},await key(),E.encode(value));
  const c=base64(cipher);if(c.length>4096)throw Error('Hook storage unavailable');
  if(prior){await db.prepare('UPDATE workflow_drive_hook_secret SET iv=?,ciphertext=? WHERE id=1 AND binding_hash=? AND iv=? AND ciphertext=?').bind(base64(iv),c,await binding,prior.row.iv,prior.row.ciphertext).run()}
  else await db.prepare('INSERT OR IGNORE INTO workflow_drive_hook_secret(id,binding_hash,iv,ciphertext) VALUES(1,?,?,?)').bind(await binding,base64(iv),c).run();
  const stored=await loadReceipt();if(stored===null||!same(E.encode(stored.secret),E.encode(secret))||id!==null&&stored.id!==id)throw Error('Hook secret persistence not verified');
 }
 async function persistSecret(secret){return save(secret)}
 async function persistReceipt(id,secret){if(!validId(id))throw Error('Hook storage unavailable');return save(secret,id)}
 return {load,loadReceipt,persistSecret,persistReceipt,bindingHash:()=>binding};
}
