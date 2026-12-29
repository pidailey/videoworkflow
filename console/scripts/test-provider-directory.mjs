import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import {providerDirectory,providerDirectoryCss} from '../worker/provider-directory.js';
import {client} from '../worker/studio-client.js';
import {css} from '../worker/studio-style.js';

// Fixed official destination/asset hashes, not provider calls or status claims.
const expected=[
 [
  "Cloudflare",
  "https://dash.cloudflare.com/",
  "69b9c2942d7183475f509180e2bc20e134303c65de0fa1745368e9d769d73b9b"
 ],
 [
  "Oracle Cloud",
  "https://cloud.oracle.com/",
  null
 ],
 [
  "Neon",
  "https://console.neon.tech/",
  "04cb959e68c9555ab3dd9ad60bffb6f3cb6948a8034c88ae03f4b4124b69c8ee"
 ],
 [
  "GitHub",
  "https://github.com/settings/developers",
  "99f4edb33272b70febb8d210ee7d5244cff4fcc40c179b0baee58f56c0f7bef8"
 ],
 [
  "PyPI",
  "https://pypi.org/manage/project/pidailey/releases/",
  "b6f8750c8e45211d2567e8a693d0d5d9094c616399284ed2fc7149ee427c230e"
 ],
 [
  "Composio",
  "https://dashboard.composio.dev/",
  "d7e225571daa318c1a5a2572ca65cf7e358c87b08a227355a453f852f46fc40f"
 ],
 [
  "Google Cloud APIs",
  "https://console.cloud.google.com/apis/dashboard",
  "d7bd51f3352606c0576282087389be1f87e4dd948769c596914211899d31f853"
 ],
 [
  "YouTube",
  "https://studio.youtube.com/",
  "fb522efdff2f65a647c64368defa49e970418db88cce632fa5fde28be96f56f8"
 ],
 [
  "vidIQ",
  "https://app.vidiq.com/",
  "5bebd7b22fcba358473d28a11c47056f34068c34f07956b94ee94b80dfec526a"
 ],
 [
  "GoatCounter",
  "https://subhajit.goatcounter.com/",
  "ec24c969e4822b6e9494dd9fec78ae61539be925910830dc6d7fbe2924070ca8"
 ],
 [
  "UptimeRobot",
  "https://dashboard.uptimerobot.com/",
  "5e341d07a368b4665648d21733d5d8ac2dace57ff5abd7f70624df0cbfc5d310"
 ],
 [
  "Discord",
  "https://discord.com/developers/applications",
  "092c8111301c1a9a6bbf8a247bbb3b862d17ccf0ed04dc77ab930e9e87d76b5e"
 ]
];
const source=providerDirectory.toString();
assert(client.includes('const providerDirectory = '+source+';'));
assert.equal(typeof runInNewContext('('+source+')'),'function');
const html=runInNewContext('('+source+')()');
assert.equal(html,providerDirectory());
assert.match(html,/<section class="provider-directory span12" aria-labelledby="provider-directory-title"><h2 id="provider-directory-title">APIs<\/h2><p class="provider-directory-label">Providers<\/p>/);
const categories=[...html.matchAll(/<div class="provider-directory-group" role="group" aria-labelledby="provider-category-(\d+)"><h3 class="provider-directory-category" id="provider-category-\1">([^<]+)<\/h3><div class="provider-directory-grid">([\s\S]*?)<\/div><\/div>/g)];
assert.deepEqual(categories.map(x=>x[2]),['Infrastructure','Database','Development','APIs &amp; automation','Content','Monitoring','Communications']);
assert.deepEqual(categories.map(x=>[...x[3].matchAll(/class="provider-directory-name">([^<]+)<\/span>/g)].map(m=>m[1])),[['Cloudflare','Oracle Cloud'],['Neon'],['GitHub','PyPI'],['Composio','Google Cloud APIs'],['YouTube','vidIQ'],['GoatCounter','UptimeRobot'],['Discord']]);
const cards=[...html.matchAll(/<details class="provider-directory-item" data-api-provider="([^"]+)"><summary class="provider-directory-tile">([\s\S]*?)<\/summary><div class="provider-directory-panel monitor-card">([\s\S]*?)<a class="cf-link provider-directory-dashboard" href="([^"]+)" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">Open dashboard[\s\S]*?<\/details>/g)];
const links=cards.map(c=>[c[0],c[4],c[2]]);
assert.equal(links.length,expected.length);
for(let i=0;i<expected.length;i++){
 const [,href,markup]=links[i], [name,url,digest]=expected[i];
 assert.equal(href,url);const parsed=new URL(href);
 assert.equal(parsed.protocol,'https:');assert(!parsed.search&&!parsed.hash&&!parsed.username&&!parsed.password);
 assert(markup.includes('<span class="provider-directory-name">'+name+'</span>'));
 const image=markup.match(/<img(?: class="provider-directory-light-mark")? src="data:image\/png;base64,([A-Za-z0-9+/=]+)" alt="" width="28" height="28" aria-hidden="true">/);
 if(digest===null){assert.equal(image,null);assert(!markup.includes('<img'));}
 else{
  assert(image,name+' official mark missing');
  const png=Buffer.from(image[1],'base64');assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(createHash('sha256').update(png).digest('hex'),digest);
 }
}
assert.doesNotMatch(html,/Drive · Gmail · Sheets · Calendar · Docs/);
const expanded=providerDirectory({github:'<p>Synthetic metric</p>'},['github']);assert.match(expanded,/data-api-provider="github" open><summary/);assert.match(expanded,/data-api-provider="github"[\s\S]*?Synthetic metric[\s\S]*?Open dashboard/);assert.equal((expanded.match(/ open><summary/g)||[]).length,1);
assert.equal(new Set(links.map(x=>x[1])).size,expected.length);
assert.equal((html.match(/<img/g)||[]).length,11);
assert.doesNotMatch(html,/<(?:script|iframe|form|input|button)|(?:src|href)="(?!data:image\/png;base64,|https:\/\/)/i);
assert.doesNotMatch(html,/Sentry|CodeRabbit|BigQuery|Auth0|Shopify|NVIDIA|OpenRouter|connected|active|status|usage/i);
assert(css.includes(providerDirectoryCss));
assert.match(providerDirectoryCss,/grid-template-columns:repeat\(auto-fill,minmax\(min\(100%,158px\),1fr\)\)/);
assert.match(providerDirectoryCss,/height:54px/);
assert.match(providerDirectoryCss,/:focus-visible/);
console.log('PASS provider directory: 12 native disclosure cards with fixed dashboard links, 11 official PNG hashes, seven categorized groups, no external asset calls, Oracle text-only, emitted client serialization, safe link attributes, responsive grid.');
