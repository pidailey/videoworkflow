// Serialized into the private Portal browser client. No imports, remote file
// transfers or permission changes. Existing server validation is authoritative.
export async function normalizeProfileAvatar(file){
 const max=1024*1024,edge=2048,decodeEdge=8192,decodePixels=16*1024*1024;
 if(!file||!Number.isSafeInteger(file.size)||file.size<1||file.size>max)throw Error('Choose a profile image up to 1 MB.');
 const type=String(file.type||'').toLowerCase();
 const eligible=['image/jpeg','image/jpg','image/png','image/webp','image/heic','image/heif','','application/octet-stream'];
 if(!eligible.includes(type))throw Error('Choose a JPEG, PNG, WebP, HEIC or HEIF still image.');
 const heif=['image/heic','image/heif'].includes(type)||(!type||type==='application/octet-stream')&&/\.(heic|heif)$/i.test(file.name||'');
 const invalid=()=>Error(heif?'This HEIC or HEIF image could not be converted. Choose a supported still image.':'This image could not be opened or resized. Choose a supported still image.');
 const buffer=await file.arrayBuffer();if(buffer.byteLength!==file.size)throw invalid();
 // HEIF is an ISO BMFF container. Reject renamed arbitrary files and sequences;
 // bound all declared image dimensions BEFORE asking a native image decoder.
 const bytes=new Uint8Array(buffer),view=new DataView(buffer),text=(i,n)=>String.fromCharCode(...bytes.subarray(i,i+n));
 const u32=i=>view.getUint32(i,false),dims=(w,h)=>Number.isSafeInteger(w)&&Number.isSafeInteger(h)&&w>0&&h>0&&w<=decodeEdge&&h<=decodeEdge&&w*h<=decodePixels;
 const u16=i=>view.getUint16(i,false),le32=i=>view.getUint32(i,true),le24=i=>bytes[i]|bytes[i+1]<<8|bytes[i+2]<<16;
 let sourceMime=null,sourceDimensions=null;
 // Derive native MIME from bytes, not platform-specific File.type. Bound
 // dimensions before decode; screen animated/truncated containers locally.
 if(bytes.length>=33&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)){
  if(u32(8)!==13||text(12,4)!=='IHDR')throw invalid();sourceMime='image/png';sourceDimensions=[u32(16),u32(20)];let i=8,ended=false;
  while(i+12<=bytes.length){const len=u32(i),kind=text(i+4,4),next=i+12+len;if(next>bytes.length||['acTL','fcTL','fdAT'].includes(kind))throw invalid();if(kind==='IEND'){ended=len===0&&next===bytes.length;break}i=next}if(!ended)throw invalid();
 }else if(bytes.length>=20&&bytes[0]===255&&bytes[1]===216){
  sourceMime='image/jpeg';let i=2,scan=false,seenScan=false,ended=false,scanBytes=0;const sof=new Set([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf]);
  while(i<bytes.length){let m;if(scan){const next=bytes.indexOf(255,i);if(next<0)throw invalid();scanBytes+=next-i;i=next+1;while(bytes[i]===255)i++;m=bytes[i++];if(m===0){scanBytes++;continue}if(m>=208&&m<=215)continue;if(!scanBytes)throw invalid();scan=false}else{if(bytes[i++]!==255)throw invalid();while(bytes[i]===255)i++;m=bytes[i++]}
   if(m===217){ended=i===bytes.length&&seenScan;break}if(m===0||m===216||m===1||m>=208&&m<=215||i+2>bytes.length)throw invalid();const len=u16(i);if(len<2||i+len>bytes.length-2)throw invalid();if(sof.has(m)){if(len<11||sourceDimensions)throw invalid();sourceDimensions=[u16(i+5),u16(i+3)]}if(m===218){if(!sourceDimensions)throw invalid();seenScan=true;scan=true;scanBytes=0}i+=len}
  if(!sourceDimensions||!ended)throw invalid();
 }else if(bytes.length>=26&&text(0,4)==='RIFF'&&text(8,4)==='WEBP'){
  if(le32(4)!==bytes.length-8)throw invalid();sourceMime='image/webp';let i=12,canvas=null;
  while(i+8<=bytes.length){const kind=text(i,4),len=le32(i+4),at=i+8,next=at+len+(len&1);if(next>bytes.length||['ANIM','ANMF'].includes(kind))throw invalid();if(kind==='VP8X'){if(len!==10||bytes[at]&2||canvas)throw invalid();canvas=[le24(at+4)+1,le24(at+7)+1]}else if(kind==='VP8L'){if(len<5||bytes[at]!==47||sourceDimensions)throw invalid();const bits=le32(at+1);sourceDimensions=[(bits&0x3fff)+1,((bits>>>14)&0x3fff)+1]}else if(kind==='VP8 '){if(len<10||bytes[at]&1||bytes[at+3]!==157||bytes[at+4]!==1||bytes[at+5]!==42||sourceDimensions)throw invalid();sourceDimensions=[(bytes[at+6]|bytes[at+7]<<8)&0x3fff,(bytes[at+8]|bytes[at+9]<<8)&0x3fff]}i=next}
  if(i!==bytes.length||!sourceDimensions||canvas&&canvas.some((v,j)=>v!==sourceDimensions[j]))throw invalid();
 }
 if(sourceMime){
  if(heif||!dims(...sourceDimensions))throw invalid();
  if(Math.max(...sourceDimensions)<=edge)return type===sourceMime?file:new Blob([buffer],{type:sourceMime});
 }else if(!heif)throw invalid();
 let count=0,spatial=0,primary=0;
 function scan(start,end,level){
  let i=start;
  while(i<end){
   if(++count>4096||end-i<8)throw invalid();
   const size=u32(i),kind=text(i+4,4),finish=i+size;
   // Still-image files need no extended/unbounded box sizes under our cap.
   if(size<8||finish>end)throw invalid();
   if(level===0&&kind==='meta'){if(size<12)throw invalid();scan(i+12,finish,1)}
   else if(level===1&&kind==='pitm'){if(size<14)throw invalid();primary++}
   else if(level===1&&kind==='iprp')scan(i+8,finish,2);
   else if(level===2&&kind==='ipco')scan(i+8,finish,3);
   else if(level===3&&kind==='ispe'){
    if(size!==20||!dims(u32(i+12),u32(i+16))||++spatial>256)throw invalid();
   }
   i=finish;
  }
 }
 let brands=[];if(!sourceMime){
 if(bytes.length<24||text(4,4)!=='ftyp')throw invalid();
 const first=u32(0);if(first<16||first>256||first>bytes.length||first%4!==0)throw invalid();
 brands=[text(8,4)];for(let i=16;i<first;i+=4)brands.push(text(i,4));
 if(!brands.some(x=>['heic','heix','heim','heis','mif1'].includes(x))||brands.some(x=>['msf1','hevc','hevx','hevm','hevs','avif','avis'].includes(x)))throw invalid();
 scan(0,bytes.length,0);if(primary!==1||!spatial)throw invalid();}
 let bitmap=null,canvas=null;
 const boundedBitmap=async(source,options)=>{
  let timer,expired=false;
  try{return await Promise.race([createImageBitmap(source,options).then(value=>{if(expired){value.close?.();return null}return value}),new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;reject(invalid())},5000)})])}
  catch{if(expired)throw invalid();return null}finally{clearTimeout(timer)}
 };
 const encode=async(canvas,mime,quality)=>{let timer;try{return await Promise.race([new Promise(resolve=>canvas.toBlob(resolve,mime,quality)),new Promise((_,reject)=>{timer=setTimeout(()=>reject(invalid()),2000)})])}finally{clearTimeout(timer)}};
 try{
  // Rewrap with a normalized HEIF MIME for browsers that recognize a valid
  // HEIC but received an empty/platform-specific File.type.
  const input=new Blob([buffer],{type:sourceMime||(brands.includes('mif1')&&!brands.includes('heic')&&!brands.includes('heix')?'image/heif':'image/heic')});
  if(typeof createImageBitmap==='function'){
   bitmap=await boundedBitmap(input,{imageOrientation:'from-image'});
  }
  if(!bitmap&&!sourceMime&&typeof Worker==='function'&&typeof createImageBitmap==='function'){
   // Native HEIC decoding is platform dependent. The pinned same-origin
   // worker decodes offline; it receives only an in-memory buffer, never a
   // URL, account identifier, or network destination. Terminate on deadline.
   const worker=new Worker('/avatar-heif-worker.js',{type:'module'});
   let timer;
   try{
    const decoded=await new Promise((resolve,reject)=>{
     timer=setTimeout(()=>reject(invalid()),12000);
     worker.onmessage=e=>{const v=e.data;if(!v||v.error||!dims(v.width,v.height)||!(v.bytes instanceof ArrayBuffer)||v.bytes.byteLength!==v.width*v.height*4)reject(invalid());else resolve(v)};
     worker.onerror=()=>reject(invalid());worker.onmessageerror=()=>reject(invalid());
     worker.postMessage(buffer,[buffer]);
    });
    bitmap=await boundedBitmap(new ImageData(new Uint8ClampedArray(decoded.bytes),decoded.width,decoded.height),{});
   }finally{clearTimeout(timer);worker.terminate()}
  }
  if(!bitmap)throw invalid();
  if(!dims(bitmap.width,bitmap.height))throw invalid();
  canvas=document.createElement('canvas');
  // Preserve aspect ratio and orientation. Never grow the frame; reduce only
  // to the existing server dimension/byte ceiling and strip EXIF by encoding.
  const scale=Math.min(1,edge/Math.max(bitmap.width,bitmap.height));
  let width=Math.max(1,Math.round(bitmap.width*scale)),height=Math.max(1,Math.round(bitmap.height*scale));
  for(let i=0;i<4;i++){
   canvas.width=width;canvas.height=height;const alpha=sourceMime==='image/png'||sourceMime==='image/webp',ctx=canvas.getContext('2d',{alpha});if(!ctx)throw invalid();
   if(!alpha){ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height)}ctx.drawImage(bitmap,0,0,width,height);
   // Preserve alpha for PNG/WebP; browser fallback to PNG is accepted but
   // never silently flatten transparent pictures just to satisfy size.
   const formats=sourceMime==='image/png'?['image/png','image/webp']:sourceMime==='image/webp'?['image/webp','image/png']:['image/jpeg'];
   for(const mime of formats)for(const quality of mime==='image/png'?[undefined]:[0.92,0.8,0.65]){
    const output=await encode(canvas,mime,quality);
    if(output&&formats.includes(output.type)&&output.size>0&&output.size<=max)return output;
   }
   width=Math.max(1,Math.floor(width*.75));height=Math.max(1,Math.floor(height*.75));
  }
  throw invalid();
 }catch{throw invalid()}finally{bitmap?.close?.();if(canvas){canvas.width=1;canvas.height=1}}
}
