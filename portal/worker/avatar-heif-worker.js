// Build a same-origin, separate browser module worker. The unmodified
// decoder is loaded as a replaceable module, never evaluated as a string.
export function avatarHeifWorkerSource(libraryPath){
 return 'import buildLibheif from '+JSON.stringify(libraryPath)+';\n'+`const lib=buildLibheif();
const valid=(w,h)=>Number.isSafeInteger(w)&&Number.isSafeInteger(h)&&w>0&&h>0&&w<=8192&&h<=8192&&w*h<=16*1024*1024;
let used=false;
self.onmessage=async event=>{
 if(used)return;used=true;
 let decoder,images;
 try{
  const buffer=event.data;if(!(buffer instanceof ArrayBuffer)||!buffer.byteLength||buffer.byteLength>1024*1024)throw Error('Invalid image');
  decoder=new lib.HeifDecoder();images=decoder.decode(buffer);
  if(!Array.isArray(images)||!images.length||images.length>256)throw Error('Invalid image');
  const primaries=images.filter(x=>x.is_primary());if(primaries.length!==1)throw Error('Invalid image');
  const image=primaries[0],w=image.get_width(),h=image.get_height();
  if(!valid(w,h))throw Error('Invalid image size');
  for(const item of images)if(!valid(item.get_width(),item.get_height()))throw Error('Invalid image size');
  const target=new ImageData(w,h);
  const pixels=await new Promise((resolve,reject)=>image.display(target,value=>value?resolve(value):reject(Error('Invalid image'))));
  if(pixels.width!==w||pixels.height!==h||pixels.data.length!==w*h*4)throw Error('Invalid image');
  const data=pixels.data,pixelBuffer=data.buffer===target.data.buffer&&data.byteOffset===0&&data.byteLength===data.buffer.byteLength?data.buffer:new Uint8ClampedArray(data).buffer;self.postMessage({width:w,height:h,bytes:pixelBuffer},[pixelBuffer]);
 }catch{self.postMessage({error:true})}finally{
  if(Array.isArray(images))for(const image of images){try{image.free()}catch{}}
  if(decoder?.decoder){try{lib.heif_context_free(decoder.decoder)}catch{}}
  self.close();
 }
};`;
}
