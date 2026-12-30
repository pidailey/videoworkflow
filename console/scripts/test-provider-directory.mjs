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
  "22b4f5f7c419e6facf05a31fdb04f47aa89f10a0e64f18fdbe9269abd2446ad0"
 ],
 [
  "Neon",
  "https://console.neon.tech/",
  "04cb959e68c9555ab3dd9ad60bffb6f3cb6948a8034c88ae03f4b4124b69c8ee"
 ],
 [
  "Google Drive",
  "https://drive.google.com/drive/my-drive",
  "01200d5ee6382845141d3ce92df3f6d18423e90a6fe6024d719c44a702a308d3"
 ],
 [
  "Auth0",
  "https://manage.auth0.com/",
  "51d55826e18694bb0b65083171a7ded9ad2a74b124a87d30c1c50e6ee749584d"
 ],
 [
  "GitHub",
  "https://github.com/settings/developers",
  "99f4edb33272b70febb8d210ee7d5244cff4fcc40c179b0baee58f56c0f7bef8"
 ],
 [
  "GitLab",
  "https://gitlab.com/dashboard/projects",
  "6ee2ff1c431b17055d2e4b95324539a5f6a9622d4db455dccc5c68e63858ff57"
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
  "Hugging Face",
  "https://huggingface.co/settings/tokens",
  "6d7e1a4b67f7e13a68b206732b5f2fb4ffc0df0c15e208e9cc7ab1adca827a53"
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
  "Instagram",
  "https://developers.facebook.com/apps/",
  "607f253768100dc0e6b4d1308016cf14062fdfc42406077ecb0063e4468f9df2"
 ],
 [
  "TikTok",
  "https://developers.tiktok.com/apps/",
  "cf85a069182d2b83930d85b764cd7603b47d6710d9017a39c7c4c38fd51aa866"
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
  "Google Analytics",
  "https://analytics.google.com/analytics/web/",
  "ce585db82f26dec741483d55bdc08b94dd8da45e797f298b8c6434102f64a52a"
 ],
 [
  "Sentry",
  "https://sentry.io/organizations/",
  "8e3b6ea964bad48d97ee8dbed5c7a12a3c0293c0f49b50a9056b87b2c6058c51"
 ],
 [
  "Discord",
  "https://discord.com/developers/applications",
  "092c8111301c1a9a6bbf8a247bbb3b862d17ccf0ed04dc77ab930e9e87d76b5e"
 ],
 [
  "Gmail",
  "https://mail.google.com/",
  "bf381a49c66a8826594b580f623d71248e04b21563412683ceee9c529e656e93"
 ]
];
const source=providerDirectory.toString();
assert(client.includes('const providerDirectory = '+source+';'));
assert.equal(typeof runInNewContext('('+source+')'),'function');
const html=runInNewContext('('+source+')()');
assert.equal(html,providerDirectory());
assert.match(html,/<section class="provider-directory span12" aria-labelledby="provider-directory-title"><h2 id="provider-directory-title">APIs<\/h2><p class="provider-directory-label">Providers<\/p>/);
const categories=[...html.matchAll(/<div class="provider-directory-group" role="group" aria-labelledby="provider-category-(\d+)"><h3 class="provider-directory-category" id="provider-category-\1">([^<]+)<\/h3><div class="provider-directory-grid">([\s\S]*?)<\/div><\/div>/g)];
assert.deepEqual(categories.map(x=>x[2]),['Infrastructure','Database &amp; storage','Identity','Development','APIs &amp; automation','AI models','Content','Monitoring','Communications']);
assert.deepEqual(categories.map(x=>[...x[3].matchAll(/class="provider-directory-name">([^<]+)<\/span>/g)].map(m=>m[1])),[["Cloudflare", "Oracle Cloud"], ["Neon", "Google Drive"], ["Auth0"], ["GitHub", "GitLab", "PyPI"], ["Composio", "Google Cloud APIs"], ["Hugging Face"], ["YouTube", "vidIQ", "Instagram", "TikTok"], ["GoatCounter", "UptimeRobot", "Google Analytics", "Sentry"], ["Discord", "Gmail"]]);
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
assert.equal((html.match(/<img/g)||[]).length,21);
assert.doesNotMatch(html,/<(?:script|iframe|form|input|button)|(?:src|href)="(?!data:image\/png;base64,|https:\/\/)/i);
assert.doesNotMatch(html,/CodeRabbit|BigQuery|Shopify|NVIDIA|OpenRouter|connected|active|status|usage/i);
assert(css.includes(providerDirectoryCss));
assert.match(providerDirectoryCss,/grid-template-columns:repeat\(auto-fill,minmax\(min\(100%,158px\),1fr\)\)/);
assert.match(providerDirectoryCss,/height:54px/);
assert.match(providerDirectoryCss,/:focus-visible/);
console.log('PASS provider directory: 21 native disclosure cards with fixed dashboard links, 21 official PNG hashes, nine categorized groups, no external asset calls, emitted client serialization, safe link attributes, responsive grid.');
