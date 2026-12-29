import {randomBytes,randomInt,timingSafeEqual,createHmac} from 'node:crypto';
export const randomToken=(bytes=32)=>randomBytes(bytes).toString('base64url');
export const sixDigitCode=()=>String(randomInt(0,1_000_000)).padStart(6,'0');
export const validToken=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x);
export const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{22}$/.test(x);
export const safeEqual=(a,b)=>{if(typeof a!=='string'||typeof b!=='string')return false;const aa=Buffer.from(a),bb=Buffer.from(b);return aa.length===bb.length&&timingSafeEqual(aa,bb)};
export function secretReady(secret){return typeof secret==='string'&&/^[a-f0-9]{64}$/i.test(secret)}
export function mac(secret,kind,value){if(!secretReady(secret))throw Error('Portal auth not configured');return createHmac('sha256',Buffer.from(secret,'hex')).update(kind+'\0'+value).digest('hex')}
export function normalizeEmail(x){
 if(typeof x!=='string')return null;let s=x.trim().toLowerCase();
 return s.length<=254&&/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(s)&&!s.startsWith('.')&&!s.includes('..')&&!s.split('@')[0].endsWith('.')?s:null;
}
