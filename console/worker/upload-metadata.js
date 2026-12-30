// Exact single-member metadata package decoder, used only after creator-only
// canonical readback. No filesystem extraction, provider locator, or ZIP
// content is sent to the browser. Reject ambiguous headers/paths, encryption,
// descriptors, extra entries, ZIP64, comments, duplicate JSON keys and bombs.
import {parseNative,normal,canonical} from './canonical-manual-assignment.js';
import {readUploadMetadataPackage} from './run-lifecycle.js';
const MAX=65536,ZIPMAX=1048576,name='upload-metadata.json';
const fail=(status=503)=>{const e=Error('Private upload metadata unavailable.');e.status=status;throw e};
const exact=(v,fields)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...fields].sort().join(',');
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s)&&!/^0+$/.test(s);
const digest=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
const crc32=b=>{let c=0xffffffff;for(const x of b){c^=x;for(let bit=0;bit<8;bit++)c=(c>>>1)^(0xedb88320&-(c&1))}return (c^0xffffffff)>>>0};
const utf8=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
async function inflateBounded(bytes,size){
 try{
  const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),out=new Uint8Array(size);let offset=0,timer;
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('ZIP read timeout')),10000)});
  try{for(;;){const {done,value}=await Promise.race([reader.read(),timeout]);if(done)break;if(!(value instanceof Uint8Array)||value.length===0||offset+value.length>size)fail();out.set(value,offset);offset+=value.length;}}
  finally{clearTimeout(timer);reader.cancel().catch(()=>{})}
  if(offset!==size)fail();return out;
 }catch{fail()}
}
export async function decodeUploadMetadata(bytes,expectedSha){
 if(!(bytes instanceof Uint8Array)||bytes.length<100||bytes.length>ZIPMAX||!hex(expectedSha,64))fail();
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true),end=bytes.length-22;
 try{
  // Canonical package is exactly local header + sole member + central entry
  // + terminal EOCD, no archive comment, concatenation or hidden payload.
  if(u32(end)!==0x06054b50||u16(end+4)!==0||u16(end+6)!==0||u16(end+8)!==1||u16(end+10)!==1||u16(end+20)!==0)fail();
  const central=u32(end+16),clen=u32(end+12);
  if(central<30+name.length||central+clen!==end||clen!==46+name.length||u32(central)!==0x02014b50||u16(central+30)!==0||u16(central+32)!==0||u16(central+34)!==0||u16(central+28)!==name.length||u32(central+42)!==0||utf8.decode(bytes.subarray(central+46,end))!==name)fail();
  const flags=u16(central+8),method=u16(central+10),crc=u32(central+16),compressed=u32(central+20),size=u32(central+24),attrs=u32(central+38),mode=(attrs>>>16)&0xf000;
  if(flags!==0&&flags!==0x800||![0,8].includes(method)||size<1||size>MAX||compressed<1||compressed>ZIPMAX||method===0&&compressed!==size||mode!==0&&mode!==0x8000||(attrs&0x10)!==0||u16(central+6)>20)fail();
  if(u32(0)!==0x04034b50||u16(4)!==u16(central+6)||u16(6)!==flags||u16(8)!==method||u16(10)!==u16(central+12)||u16(12)!==u16(central+14)||u32(14)!==crc||u32(18)!==compressed||u32(22)!==size||u16(26)!==name.length||u16(28)!==0||utf8.decode(bytes.subarray(30,30+name.length))!==name||30+name.length+compressed!==central)fail();
  const packed=bytes.subarray(30+name.length,central),raw=method===0?Uint8Array.from(packed):await inflateBounded(packed,size);
  if(raw.length!==size||crc32(raw)!==crc||await digest(raw)!==expectedSha)fail();
  const parsed=parseNative(utf8.decode(raw));if(canonical(parsed?.schema)!=='1')fail();
  const metadata=normal(parsed),bounded=(s,n)=>typeof s==='string'&&!!s.trim()&&[...s].length<=n&&!/[\x00-\x08\x0b-\x1f\ud800-\udfff]/u.test(s);
  if(!exact(metadata,['schema','title','description','tags','summary','metadata_status','source_status','source_notes'])||metadata.schema!==1||metadata.metadata_status!=='verified'||metadata.source_status!=='verified'||!bounded(metadata.title,100)||!bounded(metadata.description,5000)||!bounded(metadata.summary,4000)||!bounded(metadata.source_notes,8000)||!Array.isArray(metadata.tags)||metadata.tags.length>40||!metadata.tags.every(t=>bounded(t,100))||new Set(metadata.tags).size!==metadata.tags.length)fail();
  return {title:metadata.title,description:metadata.description,tags:metadata.tags,summary:metadata.summary};
 }catch{fail()}
}
const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});
export async function uploadMetadata(env,body,auth,fetcher=fetch){
 try{
  const p=await readUploadMetadataPackage(env,body,auth,fetcher),metadata=await decodeUploadMetadata(p.bytes,p.metadata_sha256);
  await p.recheck();
  return json({run:body.run,creation_instance:body.creation_instance,source_head:body.expected_head,revision:body.expected_revision,metadata})
 }catch(e){const s=[400,403,409,503].includes(e?.status)?e.status:503;return json({error:s===400?'Invalid upload metadata request.':s===403?'Verified creator access required.':s===409?'Current reviewed metadata unavailable or changed; refresh.':'Private upload metadata unavailable.'},s)}
}
