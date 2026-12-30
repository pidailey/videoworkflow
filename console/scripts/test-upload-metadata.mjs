import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {decodeUploadMetadata} from '../worker/upload-metadata.js';
const sha=b=>createHash('sha256').update(b).digest('hex');
const metadata={schema:1,title:'Fixture title',description:'Caption; text only',summary:'Summary',tags:['one'],metadata_status:'verified',source_status:'verified',source_notes:'Private original notes'};
const valid=Buffer.from(JSON.stringify(metadata));
const zip=(input=valid,kind='valid')=>Uint8Array.from(execFileSync('python',['-c',`import sys,zipfile,io,stat
raw=sys.stdin.buffer.read(); kind=sys.argv[1]; b=io.BytesIO()
with zipfile.ZipFile(b,'w',compression=zipfile.ZIP_DEFLATED) as z:
 i=zipfile.ZipInfo('../upload-metadata.json' if kind=='path' else 'upload-metadata.json'); i.compress_type=zipfile.ZIP_STORED if kind=='stored' else zipfile.ZIP_DEFLATED; i.external_attr=((stat.S_IFLNK if kind=='link' else stat.S_IFREG)|0o600)<<16
 if kind=='extra': i.extra=b'\\x01\\x00\\x00\\x00'
 z.writestr(i,raw)
 if kind=='two':z.writestr('other.txt','x')
 if kind=='comment':z.comment=b'x'
sys.stdout.buffer.write(b.getvalue())`,kind],{input}));
const expected={title:metadata.title,description:metadata.description,summary:metadata.summary,tags:metadata.tags};
for(const kind of ['valid','stored'])assert.deepEqual(await decodeUploadMetadata(zip(valid,kind),sha(valid)),expected);
for(const kind of ['path','link','extra','two','comment'])await assert.rejects(decodeUploadMetadata(zip(valid,kind),sha(valid)));
for(const value of [{...metadata,title:'x'.repeat(101)},{...metadata,description:'x'.repeat(5001)},{...metadata,summary:'x'.repeat(4001)},{...metadata,source_notes:'x'.repeat(8001)},{...metadata,source_status:'unknown'},{...metadata,metadata_status:'pending'},{...metadata,tags:['duplicate','duplicate']},{...metadata,tags:Array.from({length:41},(_,i)=>String(i))},{...metadata,title:'Bad\x01text'},{...metadata,source_path:'private-location'}]){const raw=Buffer.from(JSON.stringify(value));await assert.rejects(decodeUploadMetadata(zip(raw),sha(raw)))}
for(const bad of [Buffer.from('x'.repeat(65537)),Buffer.from([0xff,0xfe]),Buffer.from(valid.toString().replace('"schema":1','"schema":1.0')),Buffer.from(valid.toString().replace('"title":"Fixture title"','"title":"Fixture title","title":"Other"'))])await assert.rejects(decodeUploadMetadata(zip(bad),sha(bad)));
const original=zip();for(const corrupt of [Uint8Array.from([0x50,0x4b,3,4,...original]),original.subarray(0,original.length-1),Uint8Array.from([...original,0])])await assert.rejects(decodeUploadMetadata(corrupt,sha(valid)));
const encrypted=Uint8Array.from(original);encrypted[6]|=1;await assert.rejects(decodeUploadMetadata(encrypted,sha(valid)));
const length=Uint8Array.from(original);new DataView(length.buffer).setUint32(22,65537,true);await assert.rejects(decodeUploadMetadata(length,sha(valid)));
assert(!JSON.stringify(await decodeUploadMetadata(zip(),sha(valid))).includes('Private original notes'));
console.log('PASS strict single-member final-review ZIP decoder: stored/deflated Python files, no traversal, symlink, extra field, multi-entry, comment, trailing bytes, encryption, duplicate keys, invalid UTF-8 or oversize/schema data');
