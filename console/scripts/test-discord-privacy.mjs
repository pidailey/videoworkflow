import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {discordPrivacy} from '../worker/discord-privacy.js';
const url='https://console.pidailey.workers.dev/discord-privacy.html';
const get=discordPrivacy(new Request(url));
assert.equal(get.status,200);
assert.equal(get.headers.get('content-type'),'text/html; charset=utf-8');
assert.equal(get.headers.get('cache-control'),'no-store');
assert.equal(get.headers.get('referrer-policy'),'no-referrer');
assert.equal(get.headers.get('x-content-type-options'),'nosniff');
assert.equal(get.headers.get('x-frame-options'),'DENY');
assert.equal(get.headers.get('content-security-policy'),"default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
assert.equal(get.headers.get('set-cookie'),null);
const bytes=Buffer.from(await get.arrayBuffer());
assert.equal(bytes.length,11441);
assert.equal(createHash('sha256').update(bytes).digest('hex'),'71eebec2f9678b9d1706d674f2639e4e8b860ff190575b52cffabd8e8ac556c6');
const html=bytes.toString('utf8');
assert.match(html,/separately opt in to detailed notices/);
assert.match(html,/verified creator username when recorded/);
assert.match(html,/future verified notices.*all 16 active workflow domains/);
assert.match(html,/Authentication success is a separate, optional category, off until explicitly enabled/);
assert.match(html,/Workflow website, Python SDK or Console/);
assert.match(html,/failed, replayed or restored sessions and refreshes do not generate notices/);
assert.match(html,/Key rotations do not generate notices/);
assert.match(html,/Authentication notices without details contain no user identity or location/);
assert.match(html,/detailed authentication notices are separately enabled for the bound channel.*verified sign-in email/);
assert.match(html,/never from raw input or a guessed master-account address/);
assert.match(html,/unavailable email or location is omitted/);
assert.match(html,/No authentication notice contains a username, IP address, exact coordinates, auth key, verification code or session credential/);
assert.match(html,/approximate city and country supplied by Cloudflare edge request metadata/);
assert.doesNotMatch(html,/city, region and country|city\/region\/country/);
assert.match(html,/no location tracking, geolocation lookup or fallback/);
assert.match(html,/without detailed-notice opt-in they contain no email or location/);
assert.match(html,/approximate location are retained only in the short-lived delivery receipt/);
assert.match(html,/Authentication-event references are independent of session credentials/);
assert.match(html,/Other workflow details contain the verified catalog framework label.*not the run name or raw task inputs/);
assert.match(html,/Read-only administrator may inspect safe setup status but cannot change it/);
assert.match(html,/cleared when delivery terminates/);
assert.match(html,/mailto:youtube.pidailey@gmail.com/);
assert.doesNotMatch(html,/<script\b|<form\b|<iframe\b|https?:\/\//i);
const head=discordPrivacy(new Request(url,{method:'HEAD'}));
assert.equal(head.status,200);assert.equal(await head.text(),'');
assert.equal(head.headers.get('content-security-policy'),get.headers.get('content-security-policy'));
for(const method of ['POST','PUT','DELETE','OPTIONS','PATCH']){
 const r=discordPrivacy(new Request(url,{method}));assert.equal(r.status,405);
 assert.equal(r.headers.get('allow'),'GET, HEAD');assert.equal(await r.text(),'');
}
for(const wrong of ['https://console.pidailey.workers.dev/','https://console.pidailey.workers.dev/discord-privacy.html/','https://preview.console.pidailey.workers.dev/discord-privacy.html','https://elsewhere.example/discord-privacy.html','http://console.pidailey.workers.dev/discord-privacy.html']){
 const r=discordPrivacy(new Request(wrong));assert.equal(r.status,404);assert.equal(await r.text(),'');
}
// Input parameters and credentials never affect the fixed data or response headers.
const probe=discordPrivacy(new Request(url+'?probe=do-not-reflect',{headers:{cookie:'synthetic=do-not-reflect',authorization:'Bearer synthetic-do-not-reflect'}}));
assert.deepEqual(Buffer.from(await probe.arrayBuffer()),bytes);
assert.equal(probe.headers.get('set-cookie'),null);
assert(![...probe.headers].flat().join(' ').includes('do-not-reflect'));
console.log('PASS exact static Discord privacy notice, no live provider calls.');
