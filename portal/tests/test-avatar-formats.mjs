// Independent deterministic normalizer and server-contract fixture matrix.
// Canvas/decode are mocked; real image bytes were generated locally, not downloaded.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {crc32} from 'node:zlib';
import {normalizeProfileAvatar} from '../worker/avatar-input.js';
import {validAvatar,MAX_AVATAR} from '../worker/profile-image.js';
const fixture=name=>readFileSync(new URL('./fixtures/avatars/'+name,import.meta.url));
const png=fixture('alpha-rectangle.png');
const fixtures=[
 ['alpha-rectangle.png','image/png',96,64],['square.png','image/png',64,64],
 ['progressive-rectangle.jpg','image/jpeg',96,64],['alpha-lossless.webp','image/webp',96,64],
 ['alpha-lossy.webp','image/webp',96,64],['interlaced-alpha.png','image/png',96,64],
 ['edge-2048.png','image/png',2048,31],['edge-2049.png','image/png',2049,31],
 ['oversized-compressed.png','image/png',3000,2000],['oversized-compressed.jpg','image/jpeg',3000,2000],
 ['oversized-compressed.webp','image/webp',3000,2000]
];
function paddedPng(size){
 const payload=Buffer.alloc(size-png.length-12,120);payload.write('Comment\0');
 const chunk=Buffer.alloc(12+payload.length);chunk.writeUInt32BE(payload.length);chunk.write('tEXt',4);payload.copy(chunk,8);
 chunk.writeUInt32BE(crc32(chunk.subarray(4,8+payload.length)),8+payload.length);
 return Buffer.concat([png.subarray(0,-12),chunk,png.subarray(-12)])
}
let active=null,decoded=0,closed=0,draws=0,canvas=null,encoded=[];
const output=async f=>new Uint8Array(await f.arrayBuffer());
globalThis.createImageBitmap=async blob=>{
 assert(active,'unexpected decode');assert.equal(blob.type,active.mime);assert.deepEqual(await output(blob),new Uint8Array(active.raw));
 decoded++;return {width:active.w,height:active.h,close(){closed++}};
};
globalThis.document={createElement(tag){assert.equal(tag,'canvas');return canvas={
 width:0,height:0,getContext(type,opts){assert.equal(type,'2d');const alpha=active.mime!=='image/jpeg';assert.equal(opts.alpha,alpha);return {
  fillRect(){assert(!alpha)},drawImage(b,x,y,w,h){assert.equal(w,canvas.width);assert.equal(h,canvas.height);draws++}
 }},
 toBlob(resolve,mime){encoded.push([mime,this.width,this.height]);const ext={ 'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[mime];const stem=active.name.replace(/\.[^.]+$/,'');const payload=fixture(stem+'-normalized.'+ext);assert.equal(this.width,2048);assert.equal(this.height,Math.round(active.h*2048/active.w));resolve(new Blob([payload],{type:mime}));}
}}};
for(const [name,mime,w,h] of fixtures){
 const raw=fixture(name),size=raw.length,resize=w>2048;
 assert(size<=MAX_AVATAR);assert.equal(validAvatar(mime,raw),!resize,'original byte contract '+name);
 for(const declared of [mime,'','application/octet-stream']){
  active={name,mime,raw,w,h};const f=new File([raw],name,{type:declared}),before=decoded,priorClose=closed,priorDraw=draws;
  const normalized=await normalizeProfileAvatar(f),bytes=await output(normalized);
  assert.equal(normalized.type,mime);assert(bytes.length<=MAX_AVATAR);assert(validAvatar(mime,bytes),'normalized server contract '+name+' '+declared);
  assert.equal(decoded-before,Number(resize));assert.equal(closed-priorClose,Number(resize));assert.equal(draws-priorDraw,Number(resize));
  if(resize){assert.equal(canvas.width,1);assert.equal(canvas.height,1);assert.deepEqual(encoded.at(-1),[mime,2048,Math.round(h*2048/w)])}
  else assert.deepEqual(bytes,new Uint8Array(raw),'no unnecessary re-encode '+name);
 }
}
active=null;
for(const size of [MAX_AVATAR-1,MAX_AVATAR]){
 const bytes=paddedPng(size),normalized=await normalizeProfileAvatar(new File([bytes],'limit.png',{type:'image/png'}));assert.equal(normalized.size,size);assert(validAvatar('image/png',await output(normalized)));
}
for(const f of [new File([paddedPng(MAX_AVATAR+1)],'over.png',{type:'image/png'}),new File(['bad'],'bad.png',{type:'image/png'}),new File([png],'fake.svg',{type:'image/svg+xml'}),new File([png.subarray(0,-1)],'truncated.png',{type:'image/png'})]){
 await assert.rejects(()=>normalizeProfileAvatar(f));
}
assert.equal(decoded,12);assert.equal(closed,12);assert.equal(draws,12);
console.log('PASS 33 PNG/JPEG/WebP format-MIME combinations, 12 bounded resize+cleanup paths, byte boundary and local negative checks (deterministic media fixtures; canvas mocked).');
