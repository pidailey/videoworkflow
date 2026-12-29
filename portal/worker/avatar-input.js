// Serialized into the private Portal browser client. No imports, remote file
// transfers or permission changes. Existing server validation is authoritative.
export async function normalizeProfileAvatar(file){
 const max=1024*1024,edge=2048,decodeEdge=8192,decodePixels=16*1024*1024;
 if(!file||!Number.isSafeInteger(file.size)||file.size<1||file.size>max)throw Error('Choose a profile image up to 1 MB.');
 if(['image/jpeg','image/png','image/webp'].includes(file.type))return file;
 const heif=['image/heic','image/heif'].includes(file.type)||(!file.type||file.type==='application/octet-stream')&&/\.(heic|heif)$/i.test(file.name||'');
 if(!heif)throw Error('Choose a JPEG, PNG, WebP, HEIC or HEIF image.');
 const invalid=()=>Error('This HEIC or HEIF image could not be converted. Choose a supported still image.');
 const buffer=await file.arrayBuffer();if(buffer.byteLength!==file.size)throw invalid();
 // HEIF is an ISO BMFF container. Reject renamed arbitrary files and sequences;
 // bound all declared image dimensions BEFORE asking a native image decoder.
 const bytes=new Uint8Array(buffer),view=new DataView(buffer),text=(i,n)=>String.fromCharCode(...bytes.subarray(i,i+n));
 const u32=i=>view.getUint32(i,false),dims=(w,h)=>Number.isSafeInteger(w)&&Number.isSafeInteger(h)&&w>0&&h>0&&w<=decodeEdge&&h<=decodeEdge&&w*h<=decodePixels;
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
 if(bytes.length<24||text(4,4)!=='ftyp')throw invalid();
 const first=u32(0);if(first<16||first>256||first>bytes.length||first%4!==0)throw invalid();
 const brands=[text(8,4)];for(let i=16;i<first;i+=4)brands.push(text(i,4));
 if(!brands.some(x=>['heic','heix','heim','heis','mif1'].includes(x))||brands.some(x=>['msf1','hevc','hevx','hevm','hevs','avif','avis'].includes(x)))throw invalid();
 scan(0,bytes.length,0);if(primary!==1||!spatial)throw invalid();
 let bitmap=null,canvas=null;
 const boundedBitmap=async(source,options)=>{
  let timer,expired=false;
  try{return await Promise.race([createImageBitmap(source,options).then(value=>{if(expired){value.close?.();return null}return value}),new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;reject(invalid())},5000)})])}
  catch{if(expired)throw invalid();return null}finally{clearTimeout(timer)}
 };
 const encode=async(canvas,quality)=>{let timer;try{return await Promise.race([new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality)),new Promise((_,reject)=>{timer=setTimeout(()=>reject(invalid()),2000)})])}finally{clearTimeout(timer)}};
 try{
  // Rewrap with a normalized HEIF MIME for browsers that recognize a valid
  // HEIC but received an empty/platform-specific File.type.
  const input=new Blob([buffer],{type:brands.includes('mif1')&&!brands.includes('heic')&&!brands.includes('heix')?'image/heif':'image/heic'});
  if(typeof createImageBitmap==='function'){
   bitmap=await boundedBitmap(input,{imageOrientation:'from-image'});
  }
  if(!bitmap&&typeof Worker==='function'&&typeof createImageBitmap==='function'){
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
   canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw invalid();
   ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);ctx.drawImage(bitmap,0,0,width,height);
   for(const quality of [0.92,0.8,0.65]){
    const output=await encode(canvas,quality);
    if(output?.type==='image/jpeg'&&output.size>0&&output.size<=max)return output;
   }
   width=Math.max(1,Math.floor(width*.75));height=Math.max(1,Math.floor(height*.75));
  }
  throw invalid();
 }catch{throw invalid()}finally{bitmap?.close?.();if(canvas){canvas.width=1;canvas.height=1}}
}
