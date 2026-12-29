import assert from 'node:assert/strict';
import {normalizeProfileAvatar} from '../worker/avatar-input.js';
import {validAvatar} from '../worker/profile-image.js';
// Real small PNG + bounded synthetic header fixtures. Canvas decoding/encoding
// is a stub in this test; the separately gated browser fixture tests pixels.
const small=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQMgn7DwAClAGcHVtGXwAAAABJRU5ErkJggg==','base64');
assert(validAvatar('image/png',new Uint8Array(small)));
const normalized=await normalizeProfileAvatar(new Blob([small],{type:''}));assert.equal(normalized.type,'image/png');assert.deepEqual(Buffer.from(await normalized.arrayBuffer()),small);
const original=new Blob([small],{type:'image/png'});assert.equal(await normalizeProfileAvatar(original),original);
const fake=Buffer.from(small);fake.writeUInt32BE(4000,16);fake.writeUInt32BE(3000,20);
let decodeCount=0,encoded=[],closed=0;
globalThis.createImageBitmap=async input=>{assert.equal(input.type,'image/png');decodeCount++;return {width:4000,height:3000,close(){closed++}}};
globalThis.document={createElement(tag){assert.equal(tag,'canvas');return {width:0,height:0,getContext(type,opts){assert.equal(type,'2d');assert.equal(opts.alpha,true);return {drawImage(){}}},toBlob(cb,mime){encoded.push([this.width,this.height,mime]);cb(new Blob([small],{type:mime}))}}}};
const resized=await normalizeProfileAvatar(new Blob([fake],{type:'application/octet-stream'}));assert.equal(resized.type,'image/png');assert.deepEqual(encoded,[[2048,1536,'image/png']]);assert.equal(decodeCount,1);assert.equal(closed,1);
const huge=Buffer.from(fake);huge.writeUInt32BE(10000,16);await assert.rejects(normalizeProfileAvatar(new Blob([huge],{type:'image/png'})));assert.equal(decodeCount,1,'unbounded dimensions never decode');
await assert.rejects(normalizeProfileAvatar(new Blob([new Uint8Array(1024*1024+1)],{type:'image/png'})));await assert.rejects(normalizeProfileAvatar(new Blob(['<svg/>'],{type:'image/png'})));assert.equal(decodeCount,1);
console.log('PASS avatar input: byte-signature MIME repair, bounded rescale mock preserving alpha, unsupported/oversized image rejected before decode.');
