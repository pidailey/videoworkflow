// Structural image checks shared by the private own-profile and run-scoped photo endpoints.
export const MAX_AVATAR=1024*1024;
const MAX_DIMENSION=2048;
const validDimensions = (width,height) => Number.isInteger(width) && Number.isInteger(height) && width>0 && height>0 && width<=MAX_DIMENSION && height<=MAX_DIMENSION;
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
function png(b,checkDimensions){
 if(b.length<45 || ![137,80,78,71,13,10,26,10].every((x,i)=>b[i]===x))return false;
 let i=8,header=false,data=false;
 while(i+12<=b.length){
  const len=be32(b,i),type=ascii(b,i+4,4),start=i+8,end=start+len,next=end+4;
  if(next>b.length || !/^[A-Za-z]{4}$/.test(type) || crc32(b,i+4,end)!==be32(b,end))return false;
  if(!header){
   if(type!=='IHDR'||len!==13||!checkDimensions(be32(b,start),be32(b,start+4)))return false;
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
function jpeg(b,checkDimensions){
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
   if(dimensions||len<11||b[i+2]!==8||!checkDimensions(be16(b,i+5),be16(b,i+3)))return false;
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
function webp(b,checkDimensions){
 if(b.length<26||ascii(b,0,4)!=='RIFF'||ascii(b,8,4)!=='WEBP'||le32(b,4)!==b.length-8)return false;
 let i=12,canvas=null,image=null;
 while(i+8<=b.length){
  const type=ascii(b,i,4),len=le32(b,i+4),start=i+8,end=start+len,next=end+(len&1);
  if(next>b.length)return false;
  if(type==='ANIM'||type==='ANMF')return false;
  if(type==='VP8X'){
   if(canvas||i!==12||len!==10||b[start]&2)return false;
   canvas=[le24(b,start+4)+1,le24(b,start+7)+1];
   if(!checkDimensions(...canvas))return false;
  }
  if(type==='VP8 '){
   if(image||len<10||b[start]&1||b[start+3]!==0x9d||b[start+4]!==1||b[start+5]!==0x2a)return false;
   image=[(b[start+6]|b[start+7]<<8)&0x3fff,(b[start+8]|b[start+9]<<8)&0x3fff];
   if(!checkDimensions(...image))return false;
  }
  if(type==='VP8L'){
   if(image||len<5||b[start]!==0x2f)return false;
   const bits=le32(b,start+1);
   if(bits>>>29)return false;
   image=[(bits&0x3fff)+1,((bits>>>14)&0x3fff)+1];
   if(!checkDimensions(...image))return false;
  }
  i=next;
 }
 return i===b.length&&!!image&&(!canvas||(canvas[0]===image[0]&&canvas[1]===image[1]));
}
// Return only fixed input error codes, never parser internals or file data.
// The same structural parser still decides acceptance for upload, private
// retrieval and shared creator photos; dimensions and encoded size are
// independent ceilings.
export function avatarValidation(mime,b){
 if(!['image/png','image/jpeg','image/webp'].includes(mime))return 'avatar_format';
 if(!(b instanceof Uint8Array)||!b.length)return 'avatar_invalid';
 if(b.length>MAX_AVATAR)return 'avatar_size';
 let oversized=false;
 const checkDimensions=(w,h)=>{
  if(validDimensions(w,h))return true;
  if(Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&(w>MAX_DIMENSION||h>MAX_DIMENSION))oversized=true;
  return false
 };
 const accepted=mime==='image/png'?png(b,checkDimensions):mime==='image/jpeg'?jpeg(b,checkDimensions):webp(b,checkDimensions);
 return accepted?null:oversized?'avatar_dimensions':'avatar_invalid';
}
export function validAvatar(mime,b){return avatarValidation(mime,b)===null}
export function storedBytes(value){
 if(value instanceof Uint8Array)return value;
 if(value instanceof ArrayBuffer)return new Uint8Array(value);
 if(Array.isArray(value)&&value.length<=MAX_AVATAR)return Uint8Array.from(value);
 return null;
}


// Share decoded-image containers only: remove comments, EXIF/GPS, XMP,
// arbitrary application/chunk data and embedded colour profiles. Preserve pixel
// streams and the structural colour/alpha metadata necessary for display.
// The owner-only profile endpoint keeps its existing exact bytes.
const concatenate=parts=>{const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let at=0;for(const p of parts){out.set(p,at);at+=p.length}return out};
export function sharedAvatarBytes(mime,b){
 if(!validAvatar(mime,b))return null;
 let out;
 if(mime==='image/png'){
  const allowed=new Set(['IHDR','PLTE','IDAT','IEND','tRNS','gAMA','cHRM','sRGB','sBIT','bKGD','pHYs']);
  const parts=[b.subarray(0,8)];
  for(let i=8;i<b.length;){const end=i+12+be32(b,i),type=ascii(b,i+4,4);if(allowed.has(type))parts.push(b.subarray(i,end));i=end}
  out=concatenate(parts)
 }else if(mime==='image/jpeg'){
  const parts=[b.subarray(0,2)];let i=2,scan=false;
  while(i<b.length){
   if(scan){
    const start=i;let next;
    // Preserve entropy stream byte-for-byte including stuffed/restart markers.
    while((next=b.indexOf(255,i))>=0){let j=next+1;while(b[j]===255)j++;const m=b[j];if(m===0||m>=208&&m<=215){i=j+1;continue}parts.push(b.subarray(start,next));i=next;scan=false;break}
    if(scan)return null
   }
   const start=i++;while(b[i]===255)i++;const m=b[i++];
   if(m===217){parts.push(b.subarray(start,i));break}
   const n=be16(b,i),end=i+n;
   // Fixed APP14 Adobe segment carries only transform flags; APP0 thumbnails,
   // all other APP and COM payloads are private and excluded.
   if(m===238&&n===14&&ascii(b,i+2,5)==='Adobe'||!(m>=224&&m<=239||m===254))parts.push(b.subarray(start,end));
   if(m===218)scan=true;i=end
  }
  out=concatenate(parts)
 }else{
  const parts=[b.slice(0,12)],allowed=new Set(['VP8X','VP8 ','VP8L','ALPH']);
  for(let i=12;i<b.length;){const type=ascii(b,i,4),n=le32(b,i+4),end=i+8+n+(n&1);if(allowed.has(type)){const part=b.slice(i,end);if(type==='VP8X')part[8]&=~(32|8|4);parts.push(part)}i=end}
  out=concatenate(parts);new DataView(out.buffer).setUint32(4,out.length-8,true)
 }
 return validAvatar(mime,out)?out:null
}
