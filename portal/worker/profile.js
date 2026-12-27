import {currentAccount,json,limit,portalReady} from './auth.js';

const MAX_AVATAR = 512 * 1024, MAX_PROFILE_BYTES = 1024;
const MAX_DIMENSION = 2048, AVATAR_BUDGET = 32 * 1024 * 1024;
const TYPES = new Set(['image/jpeg','image/png','image/webp']);
const ownHeaders = {'cross-origin-resource-policy':'same-origin','cache-control':'private, no-store'};
const reply = (body,status=200,extra={}) => json(body,status,{...ownHeaders,...extra});
const now = () => Math.floor(Date.now()/1000);
const unavailable = () => reply({error:'Account profiles are temporarily unavailable.'},503);
const changed = () => reply({error:'Account access changed.'},403);
const validUsername = value => value===null || (typeof value==='string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{2,31}$/.test(value));
const validDimensions = (width,height) => Number.isInteger(width) && Number.isInteger(height) && width>0 && height>0 && width<=MAX_DIMENSION && height<=MAX_DIMENSION;
const sameAccount = (a,b) => !!b && a.id===b.id && a.revision===b.revision && a.status===b.status && a.access===b.access;

function ascii(b,i,n){return String.fromCharCode(...b.subarray(i,i+n))}
function be16(b,i){return (b[i]<<8)|b[i+1]}
function be32(b,i){return ((b[i]<<24)|(b[i+1]<<16)|(b[i+2]<<8)|b[i+3])>>>0}
function le32(b,i){return ((b[i+3]<<24)|(b[i+2]<<16)|(b[i+1]<<8)|b[i])>>>0}
function le24(b,i){return b[i]|(b[i+1]<<8)|(b[i+2]<<16)}
const crcTable=Uint32Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0});
function crc32(b,start,end){let c=0xffffffff;for(let i=start;i<end;i++)c=crcTable[(c^b[i])&255]^(c>>>8);return (c^0xffffffff)>>>0}

// Structural checks are deliberately bounded; this is not an image decoder.
// Reject arbitrary/SVG payloads, mismatched formats, giant dimensions, trailing
// data and animated PNG/WebP. Browsers still decode the validated image bytes.
function png(b){
 if(b.length<45 || ![137,80,78,71,13,10,26,10].every((x,i)=>b[i]===x))return false;
 let i=8,header=false,data=false;
 while(i+12<=b.length){
  const len=be32(b,i),type=ascii(b,i+4,4),start=i+8,end=start+len,next=end+4;
  if(next>b.length || !/^[A-Za-z]{4}$/.test(type) || crc32(b,i+4,end)!==be32(b,end))return false;
  if(!header){
   if(type!=='IHDR'||len!==13||!validDimensions(be32(b,start),be32(b,start+4)))return false;
   const depth=b[start+8],color=b[start+9],depths={0:[1,2,4,8,16],2:[8,16],3:[1,2,4,8],4:[8,16],6:[8,16]};
   if(!depths[color]?.includes(depth)||b[start+10]!==0||b[start+11]!==0||![0,1].includes(b[start+12]))return false;
   header=true;
  }else if(type==='IHDR'||type==='acTL'||type==='fcTL'||type==='fdAT')return false;
  if(type==='IDAT'&&len>0)data=true;
  if(type==='IEND')return len===0&&data&&next===b.length;
  i=next;
 }
 return false;
}
const sofMarkers=new Set([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf]);
function jpeg(b){
 if(b.length<20 || b[0]!==0xff || b[1]!==0xd8 || b[b.length-2]!==0xff || b[b.length-1]!==0xd9)return false;
 let i=2,dimensions=false,scan=false,seenScan=false,scanBytes=0;
 while(i<b.length){
  let marker;
  if(scan){
   const next=b.indexOf(0xff,i);if(next<0)return false;
   scanBytes+=next-i;i=next+1;
   while(i<b.length&&b[i]===0xff)i++;
   marker=b[i++];
   if(marker===0){scanBytes++;continue}
   if(marker>=0xd0&&marker<=0xd7)continue;
   if(!scanBytes)return false;
   scan=false;
  }else{
   if(b[i++]!==0xff)return false;
   while(i<b.length&&b[i]===0xff)i++;
   marker=b[i++];
  }
  if(marker===0xd9)return dimensions&&seenScan&&i===b.length;
  if(marker===0||marker===0xd8||marker===0x01||marker>=0xd0&&marker<=0xd7)return false;
  if(i+2>b.length)return false;
  const len=be16(b,i),end=i+len;
  if(len<2||end>b.length-2)return false;
  if(sofMarkers.has(marker)){
   if(dimensions||len<11||b[i+2]!==8||!validDimensions(be16(b,i+5),be16(b,i+3)))return false;
   const components=b[i+7];
   if(components<1||components>4||len!==8+3*components)return false;
   dimensions=true;
  }
  if(marker===0xda){
   const components=b[i+2];
   if(!dimensions||components<1||components>4||len!==6+2*components||end>=b.length-2)return false;
   seenScan=true;scan=true;scanBytes=0;
  }
  i=end;
 }
 return false;
}
function webp(b){
 if(b.length<26||ascii(b,0,4)!=='RIFF'||ascii(b,8,4)!=='WEBP'||le32(b,4)!==b.length-8)return false;
 let i=12,canvas=null,image=null;
 while(i+8<=b.length){
  const type=ascii(b,i,4),len=le32(b,i+4),start=i+8,end=start+len,next=end+(len&1);
  if(next>b.length)return false;
  if(type==='ANIM'||type==='ANMF')return false;
  if(type==='VP8X'){
   if(canvas||i!==12||len!==10||b[start]&2)return false;
   canvas=[le24(b,start+4)+1,le24(b,start+7)+1];
   if(!validDimensions(...canvas))return false;
  }
  if(type==='VP8 '){
   if(image||len<10||b[start]&1||b[start+3]!==0x9d||b[start+4]!==1||b[start+5]!==0x2a)return false;
   image=[(b[start+6]|b[start+7]<<8)&0x3fff,(b[start+8]|b[start+9]<<8)&0x3fff];
   if(!validDimensions(...image))return false;
  }
  if(type==='VP8L'){
   if(image||len<5||b[start]!==0x2f)return false;
   const bits=le32(b,start+1);
   if(bits>>>29)return false;
   image=[(bits&0x3fff)+1,((bits>>>14)&0x3fff)+1];
   if(!validDimensions(...image))return false;
  }
  i=next;
 }
 return i===b.length&&!!image&&(!canvas||(canvas[0]===image[0]&&canvas[1]===image[1]));
}
export function validAvatar(mime,b){
 if(!(b instanceof Uint8Array)||!b.length||b.length>MAX_AVATAR)return false;
 return mime==='image/png'?png(b):mime==='image/jpeg'?jpeg(b):mime==='image/webp'?webp(b):false;
}
function storedBytes(value){
 if(value instanceof Uint8Array)return value;
 if(value instanceof ArrayBuffer)return new Uint8Array(value);
 if(Array.isArray(value)&&value.length<=MAX_AVATAR)return Uint8Array.from(value);
 return null;
}

// Stream and bound bytes regardless of Content-Length.
async function boundedBody(req,max){
 const declared=req.headers.get('content-length');
 if(declared!==null){
  if(!/^\d+$/.test(declared))return {status:400};
  if(Number(declared)>max)return {status:413};
 }
 const reader=req.body?.getReader();
 if(!reader)return {status:400};
 let size=0,parts=[];
 while(true){
  const {done,value}=await reader.read();
  if(done)break;
  size+=value.byteLength;
  if(size>max){await reader.cancel();return {status:413}}
  parts.push(value);
 }
 if(size===0)return {status:400};
 const bytes=new Uint8Array(size);
 let offset=0;for(const value of parts){bytes.set(value,offset);offset+=value.byteLength}
 return {bytes};
}
const bodyError = status => reply({error:status===413?'The profile upload is too large.':'Invalid profile input.'},status);
async function summary(db,id){
 const row=await db.prepare('SELECT username, avatar_mime IS NOT NULL AND avatar_bytes IS NOT NULL AS hasAvatar FROM portal_account_profiles WHERE account_id=?').bind(id).first();
 if(!row)return {username:null,hasAvatar:false};
 if(!validUsername(row.username))return null;
 return {username:row.username,hasAvatar:row.hasAvatar===1||row.hasAvatar===true};
}
async function checkedSummary(req,env,a){
 const data=await summary(env.WORKFLOW_DB,a.id);
 if(!sameAccount(a,await currentAccount(req,env)))return changed();
 return data?reply(data):unavailable();
}
async function allowWrite(env,a,bucket,max){
 return await limit(env.WORKFLOW_DB,'profile-'+bucket+':'+a.id,600,max,now());
}
const limited = () => reply({error:'Too many profile changes. Try again later.'},429,{'retry-after':'600'});

// The account identity is always taken from the existing private session.
// Pending and None can manage only their own profile; no role/grant is changed.
export async function profile(req,env){
 if(!portalReady(env))return unavailable();
 const m=req.method;
 if(m!=='GET'&&(new URL(req.url).origin!==env.WORKFLOW_ORIGIN||req.headers.get('origin')!==env.WORKFLOW_ORIGIN))return reply({error:'Forbidden.'},403);
 const a=await currentAccount(req,env);if(!a)return reply({error:'Sign in required.'},401);
 if(m==='GET')return checkedSummary(req,env,a);
 if(m!=='POST')return reply({error:'Not found.'},404);
 if(!await allowWrite(env,a,'username',12))return limited();
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))return bodyError(400);
 const body=await boundedBody(req,MAX_PROFILE_BYTES);if(body.status)return bodyError(body.status);
 let value;
 try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body.bytes))}catch{return bodyError(400)}
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==1||!Object.hasOwn(value,'username')||!validUsername(value.username))return bodyError(400);
 if(!sameAccount(a,await currentAccount(req,env)))return changed();
 const result=await env.WORKFLOW_DB.prepare(
  "INSERT INTO portal_account_profiles(account_id,username,updated) SELECT id,?,? FROM portal_accounts WHERE id=? AND revision=? AND status IN ('pending','approved') ON CONFLICT(account_id) DO UPDATE SET username=excluded.username,updated=excluded.updated"
 ).bind(value.username,now(),a.id,a.revision).run();
 if(result.meta?.changes!==1)return changed();
 return checkedSummary(req,env,a);
}
export async function avatar(req,env){
 if(!portalReady(env))return unavailable();
 const m=req.method;
 if(m!=='GET'&&(new URL(req.url).origin!==env.WORKFLOW_ORIGIN||req.headers.get('origin')!==env.WORKFLOW_ORIGIN))return reply({error:'Forbidden.'},403);
 const a=await currentAccount(req,env);if(!a)return reply({error:'Sign in required.'},401);
 const db=env.WORKFLOW_DB;
 if(m==='GET'){
  const row=await db.prepare('SELECT avatar_mime,avatar_bytes FROM portal_account_profiles WHERE account_id=?').bind(a.id).first();
  if(!sameAccount(a,await currentAccount(req,env)))return changed();
  if(!row||!row.avatar_mime||!row.avatar_bytes)return reply({error:'No profile picture.'},404);
  const bytes=storedBytes(row.avatar_bytes);
  if(!bytes||!validAvatar(row.avatar_mime,bytes))return unavailable();
  return new Response(bytes,{headers:{...ownHeaders,'content-type':row.avatar_mime,'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"sandbox; default-src 'none'",'x-frame-options':'DENY'}});
 }
 if(m!=='POST'&&m!=='DELETE')return reply({error:'Not found.'},404);
 if(!await allowWrite(env,a,'avatar',6))return limited();
 if(m==='DELETE'){
  if(req.body)return bodyError(400);
  if(!sameAccount(a,await currentAccount(req,env)))return changed();
  await db.prepare(
   "UPDATE portal_account_profiles SET avatar_mime=NULL,avatar_bytes=NULL,updated=? WHERE account_id=? AND EXISTS(SELECT 1 FROM portal_accounts WHERE id=? AND revision=? AND status IN ('pending','approved'))"
  ).bind(now(),a.id,a.id,a.revision).run();
  return checkedSummary(req,env,a);
 }
 const mime=(req.headers.get('content-type')||'').trim().toLowerCase();
 if(!TYPES.has(mime))return bodyError(400);
 const body=await boundedBody(req,MAX_AVATAR);if(body.status)return bodyError(body.status);
 if(!validAvatar(mime,body.bytes))return bodyError(400);
 if(!sameAccount(a,await currentAccount(req,env)))return changed();
 // Atomic quota and account revision guard; one private BLOB per account.
 const result=await db.prepare(
  "INSERT INTO portal_account_profiles(account_id,avatar_mime,avatar_bytes,updated) SELECT id,?,?,? FROM portal_accounts WHERE id=? AND revision=? AND status IN ('pending','approved') AND (SELECT COALESCE(SUM(length(avatar_bytes)),0) FROM portal_account_profiles WHERE account_id<>?)+?<=? ON CONFLICT(account_id) DO UPDATE SET avatar_mime=excluded.avatar_mime,avatar_bytes=excluded.avatar_bytes,updated=excluded.updated"
 ).bind(mime,body.bytes,now(),a.id,a.revision,a.id,body.bytes.length,AVATAR_BUDGET).run();
 if(result.meta?.changes!==1){
  if(!sameAccount(a,await currentAccount(req,env)))return changed();
  return reply({error:'Profile image storage limit reached. Try a smaller picture.'},409);
 }
 return checkedSummary(req,env,a);
}
