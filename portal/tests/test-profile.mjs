import {createHash} from 'node:crypto';
import {crc32} from 'node:zlib';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import portal from '../worker/index.js';
import {sessionHash} from '../worker/auth.js';
import {validAvatar} from '../worker/profile.js';
import {MAX_AVATAR,avatarValidation,sharedAvatarBytes,storedBytes} from '../worker/profile-image.js';

const fixtureOwner=p=>createHash('sha256').update('fixture-owner:'+p).digest('hex');
const origin='https://workflow.example.test',raw=new DatabaseSync(':memory:');
raw.exec('PRAGMA foreign_keys=ON');
for(const file of ['0010_key_auth.sql','0019_server_profiles.sql'])raw.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
let afterRead=null,beforeRun=null;
function binding(raw){return {prepare(sql){const make=(params=[])=>({
 bind(...p){return make(p)},
 first:async()=>{const value=raw.prepare(sql).get(...params)??null;if(afterRead)afterRead(sql);return value},
 run:async()=>{if(beforeRun)beforeRun(sql);return {success:true,meta:{changes:Number(raw.prepare(sql).run(...params).changes)}}}
 });return make()}}}
const env={WORKFLOW_DB:binding(raw),WORKFLOW_ORIGIN:origin,WORKFLOW_AUTH_SECRET:'a3'.repeat(32),CONSOLE_SHARED:{workflowKeyGrant:async b=>b.keyCreated==='fixture-generation'&&b.profile.startsWith('googledrive_')?{...b,ownerRef:fixtureOwner(b.profile),access:'full'}:null}};
const now=()=>Math.floor(Date.now()/1000);
function account(id,email,status,access,token,expires=now()+3600){
 raw.prepare('INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) VALUES(?,?,?,?,?,?,1,?,?)').run(id,email,'googledrive_'+id,fixtureOwner('googledrive_'+id),status,access,now(),now());
 raw.prepare('INSERT INTO portal_key_sessions(id,account_id,key_created,expires,created) VALUES(?,?,?,?,?)').run(sessionHash(env,token),id,'fixture-generation',expires,now());
 return '__Host-pidailey_workflow='+token;
}
const a=account('A'.repeat(22),'a@example.test','pending','none','A'.repeat(43));
const b=account('B'.repeat(22),'b@example.test','approved','none','B'.repeat(43));
const c=account('C'.repeat(22),'c@example.test','approved','read_only','C'.repeat(43));
const d=account('D'.repeat(22),'d@example.test','approved','full','D'.repeat(43));
const expired=account('E'.repeat(22),'e@example.test','approved','full','E'.repeat(43),now()-1);
const fixtures={"PNG":"iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGMUmhTAwMDAxMDAwMDAAAALXAD4Bv47zwAAAABJRU5ErkJggg==","JPEG":"/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDDooorlPiz/9k=","WEBP":"UklGRjgAAABXRUJQVlA4ICwAAABwAQCdASoCAAIAAUAmJaACdAFAAAD+7gpmDZIpuR/9ZX//zK//+ZX+7sAAAA==","BIGPNG":"iVBORw0KGgoAAAANSUhEUgAACAEAAAABCAIAAAAqtLKbAAAAIklEQVR4nO3BAREAAAQEMCpI9tkk1sNt69kUAAAAAADwzgETCwD2bU+bUwAAAABJRU5ErkJggg==","BIGJPEG":"/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABCAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDDooorlPiwooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKAP/2Q==","BIGWEBP":"UklGRoAAAABXRUJQVlA4IHQAAAAQCgCdASoBCAEAPm02mUmkIyKhIEgAgA2JaW7hdrEbQBPa9FXCDIIaqk122i4QZBDVUmu20XCDIIaqk122i4QZBDVUmu20XCDIIaqk122i4QZBDVUmu20WcAD+/0R3/6TiCkCf//5+Z//A//unuAAAAAAAAA==","PROGRESSIVE":"/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wgARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAVAQEBAAAAAAAAAAAAAAAAAAADBf/aAAwDAQACEAMQAAABhBRf/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABAD/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPxB//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPxB//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxB//9k=","LOSSLESS":"UklGRh4AAABXRUJQVlA4TBEAAAAvAUAAAAdQyUoUqv+BiOh/AAA="};
const bytes=Object.fromEntries(Object.entries(fixtures).map(([k,v])=>[k,Buffer.from(v,'base64')]));
const types={PNG:'image/png',JPEG:'image/jpeg',WEBP:'image/webp'};
const utf8=s=>new TextEncoder().encode(s);
function call(path,{method='GET',session,body,type,originHeader=origin}={}){
 const h={...(session?{cookie:session}:{}),...(type?{'content-type':type}:{}),...(method!=='GET'&&originHeader!==null?{origin:originHeader}:{})};
 return portal.fetch(new Request(origin+path,{method,headers:h,body}),env);
}
function setName(session,value,extra={}){return call('/api/profile',{method:'POST',session,type:'application/json',body:JSON.stringify(value),...extra})}
function photo(session,mime,body,extra={}){return call('/api/profile/avatar',{method:'POST',session,type:mime,body,...extra})}
async function checkProfile(session,expected){const r=await call('/api/profile',{session});assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.deepEqual(await r.json(),expected)}
function clearLimits(){raw.exec('DELETE FROM portal_key_limits')}

assert.equal((await call('/api/profile')).status,401);
assert.equal((await call('/api/profile/avatar')).status,401);
assert.equal((await call('/api/profile',{session:'__Host-pidailey_key='+'X'.repeat(43)})).status,401);
assert.equal((await call('/api/profile/avatar',{session:expired})).status,401);
assert.equal((await setName(expired,{username:'Expired'})).status,401);
assert.equal((await photo(expired,'image/png',bytes.PNG)).status,401);
assert.equal((await setName(a,{username:'Unsafe'},{originHeader:null})).status,403);
assert.equal((await setName(a,{username:'Unsafe'},{originHeader:'https://evil.example.test'})).status,403);
assert.equal((await photo(a,'image/png',bytes.PNG,{originHeader:'https://evil.example.test'})).status,403);
assert.equal((await call('/api/profile/avatar',{method:'DELETE',session:a,originHeader:null})).status,403);
assert.equal((await call('/api/profile?account_id='+ 'B'.repeat(22),{session:a})).status,404);

await checkProfile(a,{username:null,hasAvatar:false});
let r=await setName(a,{username:'Pidailey.Test'});
assert.equal(r.status,200);assert.deepEqual(await r.json(),{username:'Pidailey.Test',hasAvatar:false});
await checkProfile(b,{username:null,hasAvatar:false});
assert.equal((await setName(b,{username:'NoneAccount'})).status,200);
await checkProfile(b,{username:'NoneAccount',hasAvatar:false});
for(const value of [{username:'<script>'},{username:'ab'},{username:'-wrong'},{username:'a'.repeat(33)},{username:'Valid',id:'B'.repeat(22)},{username:12},{email:'private@example.test'}])assert.equal((await setName(a,value)).status,400);
assert.equal((await setName(a,{username:'Valid'},{type:'text/plain'})).status,400);
assert.equal((await setName(a,{username:'Valid'},{body:'x'.repeat(1100)})).status,413);
await checkProfile(a,{username:'Pidailey.Test',hasAvatar:false});
assert.deepEqual(raw.prepare('SELECT status,access,revision FROM portal_key_accounts WHERE id=?').get('A'.repeat(22)),Object.assign(Object.create(null),{status:'pending',access:'none',revision:1}));
let workspace=await(await call('/api/workspace',{session:a})).json();
assert.equal(workspace.status,'pending');assert.equal(workspace.access,'none');assert.deepEqual(workspace.runs,[]);
assert.equal((await call('/api/resources',{session:a})).status,403);

clearLimits();
for(const [format,mime] of Object.entries(types)){
 assert(validAvatar(mime,bytes[format]),format+' fixture must be valid');
 assert(!validAvatar(mime,bytes[format].subarray(0,bytes[format].length-1)),format+' truncated');
 assert(!validAvatar(mime,Buffer.concat([bytes[format],utf8('<svg onload=alert(1)>')])),format+' trailing payload');
 assert(!validAvatar(mime,utf8('<svg xmlns="http://www.w3.org/2000/svg"/>')),format+' SVG disguise');
 const up=await photo(a,mime,bytes[format]);assert.equal(up.status,200);assert.deepEqual(await up.json(),{username:'Pidailey.Test',hasAvatar:true});
 const img=await call('/api/profile/avatar?v=1700000000000',{session:a});assert.equal(img.status,200);
 assert.equal(img.headers.get('content-type'),mime);assert.equal(img.headers.get('cache-control'),'private, no-store');
 assert.equal(img.headers.get('cross-origin-resource-policy'),'same-origin');assert.equal(img.headers.get('x-content-type-options'),'nosniff');
 assert.match(img.headers.get('content-security-policy'),/default-src 'none'/);
 assert.deepEqual(Buffer.from(await img.arrayBuffer()),bytes[format]);
 assert.equal((await call('/api/profile/avatar',{session:b})).status,404);
 assert.equal((await call('/api/profile/avatar?account_id='+ 'A'.repeat(22),{session:b})).status,404);
}
// Apply the new migration over populated profiles; preserve usernames,
 // avatar bytes, both revision counters and FK relationships exactly.
const profilesBefore=raw.prepare('SELECT * FROM portal_key_account_profiles ORDER BY account_id').all();
const oldProfile=raw.prepare('SELECT profile_revision,avatar_revision FROM portal_key_account_profiles WHERE account_id=?').get('A'.repeat(22));
assert.throws(()=>raw.prepare("UPDATE portal_key_account_profiles SET avatar_bytes=zeroblob(524289) WHERE account_id=?").run('A'.repeat(22)),/CHECK constraint/);
raw.exec('BEGIN');
try{raw.exec(readFileSync(new URL('../migrations/0016_profile_avatar_limit.sql',import.meta.url),'utf8'));raw.exec('COMMIT')}catch(e){raw.exec('ROLLBACK');throw e}
assert.deepEqual(raw.prepare('SELECT * FROM portal_key_account_profiles ORDER BY account_id').all(),profilesBefore);
assert.deepEqual(raw.prepare('PRAGMA foreign_key_check').all(),[]);
assert.equal(raw.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name='portal_key_profile_version_after_change' AND type='trigger'").get().n,1);
assert.equal(MAX_AVATAR,1048576);
function paddedPng(size){
 const payload=Buffer.alloc(size-bytes.PNG.length-12,120);
 payload.write('Comment\0');const chunk=Buffer.alloc(12+payload.length);chunk.writeUInt32BE(payload.length,0);chunk.write('tEXt',4);payload.copy(chunk,8);
 chunk.writeUInt32BE(crc32(chunk.subarray(4,8+payload.length)),8+payload.length);
 return Buffer.concat([bytes.PNG.subarray(0,-12),chunk,bytes.PNG.subarray(-12)]);
}
for(const size of [MAX_AVATAR-1,MAX_AVATAR,MAX_AVATAR+1]){
 const image=paddedPng(size);assert.equal(image.length,size);
 assert.equal(validAvatar('image/png',image),size<=MAX_AVATAR);
 assert.equal(Boolean(storedBytes(Array.from(image))),size<=MAX_AVATAR);
 if(size<=MAX_AVATAR)assert.deepEqual(Buffer.from(sharedAvatarBytes('image/png',image)),bytes.PNG);
}
clearLimits();
const exactAvatar=paddedPng(MAX_AVATAR);
assert.equal((await photo(a,'image/png',exactAvatar)).status,200);
const exactRead=await call('/api/profile/avatar',{session:a});
assert.equal(exactRead.status,200);assert.deepEqual(Buffer.from(await exactRead.arrayBuffer()),exactAvatar);
assert.equal((await photo(a,'image/png',paddedPng(MAX_AVATAR+1))).status,413);
assert.deepEqual(Buffer.from(await (await call('/api/profile/avatar',{session:a})).arrayBuffer()),exactAvatar);
const newProfile=raw.prepare('SELECT profile_revision,avatar_revision FROM portal_key_account_profiles WHERE account_id=?').get('A'.repeat(22));
assert.equal(newProfile.profile_revision,oldProfile.profile_revision+1);assert.equal(newProfile.avatar_revision,oldProfile.avatar_revision+1);
assert.throws(()=>raw.prepare("UPDATE portal_key_account_profiles SET avatar_bytes=zeroblob(1048577) WHERE account_id=?").run('A'.repeat(22)),/CHECK constraint/);
const jpegPoly=Buffer.concat([bytes.JPEG,utf8('<svg onload=alert(1)>'),Buffer.from([0xff,0xd9])]);
assert(!validAvatar(types.JPEG,jpegPoly),'JPEG early EOI/trailing polyglot rejected');
const corruptPng=Buffer.from(bytes.PNG);corruptPng[29]^=1;assert(!validAvatar(types.PNG,corruptPng),'PNG invalid CRC');
assert(!validAvatar(types.PNG,bytes.BIGPNG),'PNG large width rejected');
assert(!validAvatar(types.JPEG,bytes.BIGJPEG),'JPEG large width rejected');
assert(!validAvatar(types.WEBP,bytes.BIGWEBP),'WebP large width rejected');
assert(validAvatar(types.JPEG,bytes.PROGRESSIVE),'progressive JPEG');
assert(validAvatar(types.WEBP,bytes.LOSSLESS),'lossless WebP');
// A highly compressed image can exceed pixel dimensions while well under
// the byte cap. Keep the same rejection boundary with a precise safe reason.
for(const format of ['PNG','JPEG','WEBP']){
 const oversized=bytes['BIG'+format];
 assert(oversized.length<MAX_AVATAR);
 assert.equal(avatarValidation(types[format],oversized),'avatar_dimensions');
 assert.equal(avatarValidation(types[format],bytes[format]),null);
}
assert.equal(avatarValidation(types.PNG,corruptPng),'avatar_invalid');
assert.equal(avatarValidation(types.PNG,paddedPng(MAX_AVATAR+1)),'avatar_size');
async function rejectAvatar(who,mime,body,status,code){
 const res=await photo(who,mime,body);assert.equal(res.status,status);
 const result=await res.json();assert.equal(result.code,code);
 assert.equal(typeof result.error,'string');assert.equal(res.headers.get('cache-control'),'private, no-store');
 assert(!JSON.stringify(result).includes('<svg'));assert(!JSON.stringify(result).includes('<html'));
}
clearLimits();
await rejectAvatar(a,'image/svg+xml',utf8('<svg/>'),400,'avatar_format');
await rejectAvatar(a,'image/png',bytes.JPEG,400,'avatar_invalid');
await rejectAvatar(a,'image/png',bytes.BIGPNG,400,'avatar_dimensions');
await rejectAvatar(a,'image/png',Buffer.alloc(MAX_AVATAR+1),413,'avatar_size');
await rejectAvatar(a,'image/png',utf8('<html>unsafe</html>'),400,'avatar_invalid');
await rejectAvatar(a,'image/png; charset=utf-8',bytes.PNG,400,'avatar_format');
clearLimits();
await rejectAvatar(a,types.JPEG,bytes.BIGJPEG,400,'avatar_dimensions');
await rejectAvatar(a,types.WEBP,bytes.BIGWEBP,400,'avatar_dimensions');
await rejectAvatar(a,types.PNG,corruptPng,400,'avatar_invalid');
assert.deepEqual(Buffer.from(await(await call('/api/profile/avatar',{session:a})).arrayBuffer()),exactAvatar,'invalid input never overwrites current avatar');
clearLimits();
assert.equal((await call('/api/profile/avatar',{method:'DELETE',session:a})).status,200);
await checkProfile(a,{username:'Pidailey.Test',hasAvatar:false});
assert.equal((await call('/api/profile/avatar',{session:a})).status,404);
clearLimits();
assert.equal((await setName(a,{username:null})).status,200);
await checkProfile(a,{username:null,hasAvatar:false});

// D1-wide bounded private avatar storage; fixture rows do not represent users.
const stmt=raw.prepare('INSERT INTO portal_key_account_profiles(account_id,avatar_mime,avatar_bytes,updated) VALUES(?,\'image/png\',zeroblob(524288),?)');
const acc=raw.prepare('INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,revision,created,updated) VALUES(?,?,?,?,\'approved\',\'none\',1,?,?)');
for(let i=0;i<64;i++){const id='quota-'+i;acc.run(id,id+'@example.test','googledrive_'+id,fixtureOwner('googledrive_'+id),now(),now());stmt.run(id,now())}
await rejectAvatar(c,'image/png',bytes.PNG,409,'avatar_storage');
assert.equal((await call('/api/profile/avatar',{session:c})).status,404);
raw.exec("DELETE FROM portal_key_accounts WHERE id LIKE 'quota-%'");
assert.equal(raw.prepare("SELECT count(*) n FROM portal_key_account_profiles WHERE account_id LIKE 'quota-%'").get().n,0);
assert.equal((await photo(c,'image/png',bytes.PNG)).status,200);

// Race: revision changes after authorization but before either write.
// SQL CAS must prevent the stale request from mutating self-profile data.
assert.equal((await setName(d,{username:'Original'})).status,200);
beforeRun=sql=>{if(sql.startsWith('INSERT INTO portal_key_account_profiles(account_id,username')){beforeRun=null;raw.prepare('UPDATE portal_key_accounts SET revision=revision+1 WHERE id=?').run('D'.repeat(22))}};
assert.equal((await setName(d,{username:'StaleWrite'})).status,403);
await checkProfile(d,{username:'Original',hasAvatar:false});
beforeRun=sql=>{if(sql.startsWith('INSERT INTO portal_key_account_profiles(account_id,avatar_mime')){beforeRun=null;raw.prepare('UPDATE portal_key_accounts SET revision=revision+1 WHERE id=?').run('D'.repeat(22))}};
assert.equal((await photo(d,'image/png',bytes.PNG)).status,403);
await checkProfile(d,{username:'Original',hasAvatar:false});

// Logout removes an exact session, but need not change account revision.
// A last-moment logout must guard all legacy profile writes, not just the
// response after a write has already changed the database.
const dSessionHash=sessionHash(env,'D'.repeat(43)),removeDSession=()=>raw.prepare('DELETE FROM portal_key_sessions WHERE id=?').run(dSessionHash);
const restoreDSession=()=>raw.prepare('INSERT INTO portal_key_sessions VALUES(?,?,?,?,?)').run(dSessionHash,'D'.repeat(22),'fixture-generation',now()+3600,now());
clearLimits();
beforeRun=sql=>{if(sql.startsWith('INSERT INTO portal_key_account_profiles(account_id,username')){beforeRun=null;removeDSession()}};
assert.equal((await setName(d,{username:'LoggedOutWrite'})).status,403);
restoreDSession();await checkProfile(d,{username:'Original',hasAvatar:false});
beforeRun=sql=>{if(sql.startsWith('INSERT INTO portal_key_account_profiles(account_id,avatar_mime')){beforeRun=null;removeDSession()}};
assert.equal((await photo(d,'image/png',bytes.PNG)).status,403);
restoreDSession();await checkProfile(d,{username:'Original',hasAvatar:false});
assert.equal((await photo(d,'image/png',bytes.PNG)).status,200);
beforeRun=sql=>{if(sql.startsWith('UPDATE portal_key_account_profiles SET avatar_mime=NULL')){beforeRun=null;removeDSession()}};
assert.equal((await call('/api/profile/avatar',{method:'DELETE',session:d})).status,403);
restoreDSession();
assert.deepEqual(Buffer.from(await(await call('/api/profile/avatar',{session:d})).arrayBuffer()),bytes.PNG);
assert.equal((await call('/api/profile/avatar',{method:'DELETE',session:d})).status,200);

// A successful remote Console grant must not validate a local session
// revoked, expired or role-changed while that lookup itself is pending.
// Check the final workspace grant specifically: its RPC is the last await
// before emitting the authenticated response, including an ETag response.
const originalGrant=env.CONSOLE_SHARED.workflowKeyGrant;
env.CONSOLE_SHARED.listSharedRuns=async()=>({runs:[]});
const initialWorkspace=await call('/api/workspace',{session:d});assert.equal(initialWorkspace.status,200);
const workspaceEtag=initialWorkspace.headers.get('etag');assert(workspaceEtag);
for(const mutate of [removeDSession,()=>raw.prepare('UPDATE portal_key_sessions SET expires=? WHERE id=?').run(now()-1,dSessionHash)]){
 let calls=0;env.CONSOLE_SHARED.workflowKeyGrant=async b=>{const grant=await originalGrant(b);if(++calls===2)mutate();return grant};
 const response=await portal.fetch(new Request(origin+'/api/workspace',{headers:{cookie:d,'if-none-match':workspaceEtag}}),env);
 assert.equal(response.status,403);assert.equal(response.headers.get('etag'),null);assert(!JSON.stringify(await response.json()).includes('d@example.test'));
 removeDSession();restoreDSession();
}
let roleChecks=0;
env.CONSOLE_SHARED.workflowKeyGrant=async b=>{const grant=await originalGrant(b);if(++roleChecks===2)raw.prepare("UPDATE portal_key_accounts SET access='read_only',revision=revision+1 WHERE id=?").run('D'.repeat(22));return grant};
assert.equal((await call('/api/workspace',{session:d})).status,403);
raw.prepare("UPDATE portal_key_accounts SET access='full',revision=revision+1 WHERE id=?").run('D'.repeat(22));
env.CONSOLE_SHARED.workflowKeyGrant=originalGrant;
delete env.CONSOLE_SHARED.listSharedRuns;

// Race: revision changes after private row read; do not send the stale profile.
afterRead=sql=>{if(sql.includes('AS legacy_has_avatar')&&!sql.includes('AS legacy_avatar_bytes')){afterRead=null;raw.prepare('UPDATE portal_key_accounts SET revision=revision+1 WHERE id=?').run('C'.repeat(22))}};
assert.equal((await call('/api/profile',{session:c})).status,403);
afterRead=sql=>{if(sql.includes('AS legacy_avatar_bytes')){afterRead=null;raw.prepare("UPDATE portal_key_accounts SET status='revoked',revision=revision+1 WHERE id=?").run('C'.repeat(22))}};
assert.equal((await call('/api/profile/avatar',{session:c})).status,403);
assert.equal((await call('/api/profile/avatar',{session:c})).status,401);
assert.equal((await setName(c,{username:'Revoked'})).status,401);
assert.equal((await photo(c,'image/png',bytes.PNG)).status,401);

// Existing owner-managed role and logout semantics remain unchanged.
for(const [session,role] of [[b,'none'],[d,'full']]){
 assert.equal((await setName(session,{username:'Account_'+role})).status,200)
}
assert.equal((await call('/api/profile/avatar',{method:'DELETE',session:d})).status,200);
const before=raw.prepare('SELECT username FROM portal_key_account_profiles WHERE account_id=?').get('D'.repeat(22)).username;
clearLimits();
raw.prepare('INSERT INTO portal_key_limits(bucket,window,count) VALUES(?,?,?)').run('profile-username:'+'D'.repeat(22),Math.floor(now()/600)*600,12);
assert.equal((await setName(d,{username:'RateLimited'})).status,429);
assert.equal(raw.prepare('SELECT username FROM portal_key_account_profiles WHERE account_id=?').get('D'.repeat(22)).username,before);
assert.equal((await call('/api/auth/logout',{method:'POST',session:d})).status,200);
assert.equal((await call('/api/profile',{session:d})).status,401);
assert.equal((await call('/api/profile/avatar',{session:d})).status,401);
raw.close();
console.log('Profile migration, isolation, role/CSRF/session/read+write race gates, image format/bounds, quota, rate, and logout tests passed.');
