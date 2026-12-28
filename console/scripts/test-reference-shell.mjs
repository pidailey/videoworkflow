
import assert from 'node:assert/strict';
import {page,manifest,sw} from '../worker/studio-page.js';
import {css} from '../worker/studio-style.js';

const ids=Array.from(page.matchAll(/\bid="([^"]+)"/g),m=>m[1]);
assert.equal(ids.length,new Set(ids).size,'no duplicate element IDs');
for(const match of page.matchAll(/aria-controls="([^"]+)"/g))assert(ids.includes(match[1]),match[1]+' target exists');
const shell=page.slice(page.indexOf('id="workflow-shell"'));
const sidebar=shell.match(/<aside class="sidebar"[^>]*>[\s\S]*?<\/aside>/)?.[0];
assert(sidebar);
assert(shell.indexOf('id="section-menu"')<shell.indexOf('id="section-sidebar"'),'mobile trigger outside drawer');
assert(sidebar.includes('id="profiles"')&&!shell.slice(shell.indexOf('</aside>')).includes('id="profiles"'),'single authorized profile select in sidebar');
for(const id of ['section-close','console-nav-search','console-nav-no-results','lock-studio'])assert(sidebar.includes('id="'+id+'"'));
assert(shell.includes('aria-controls="section-sidebar"'));
assert(shell.includes('id="section-backdrop" aria-label="Close sections" hidden'));
for(const prefix of ['console','home'])for(const name of ['help','notifications','account']){
 assert(page.includes('id="'+prefix+'-'+name+'-toggle"'));
 assert(page.includes('id="'+prefix+'-'+name+'-menu"'));
}
assert(page.includes('id="console-notification-badge" hidden'));
assert(page.includes('id="home-notification-badge" hidden'));
assert(page.includes('id="console-account-name">Private Console session'));
assert(page.includes('id="lock-home"')&&page.includes('id="lock-mobile"'));
for(const id of ['open-pidailey','open-gng-house','back-console','runSelect','refresh','liveStatus','liveClock','syncFreshness','liveNext','heading','sync','body'])assert(ids.includes(id));
assert(!ids.includes('console-module-search')&&!ids.includes('console-module-empty'));assert(!page.includes('console-home-hero'));
assert(sidesafe(sidebar));
function sidesafe(html){return !html.includes('Private studio')&&!html.includes('Pidailey Workflow</strong>')&&!html.includes('data-tab="assignments" hidden><b>')&&html.includes('data-tab="assignments" hidden>')&&html.includes('Assignments')}
assert(page.includes('Subhajit’s Console'));
assert(page.includes('Private Console session'));
assert(page.includes('Separate Drive or master-key access'));
assert(page.includes('Pidailey Workflow account portal')===false,'no portal credential form');
for(const detail of ['grid-template-areas:"topbar topbar" "sidebar main"','grid-template-columns:260px minmax(0,1fr)','height:57px','width:min(67vw,302px)','@media(max-width:760px)','transform:translateX(-105%)','visibility:hidden','@media(prefers-reduced-motion:reduce)','.assignment-row.task','.assignment-flow','[data-assignment-layer]','.assignment-row details>summary','--bg:#000000','--accent:#ffdf43','background:var(--panel)','color:var(--muted)'])assert(css.includes(detail),detail);
assert.equal(manifest.scope,'/');
assert(sw.includes('notificationclick'));
console.log('PASS: reference-matched Console topbar/sidebar, unique IDs, authorized profile slot, real modules, empty unread badge, explicit separate identity, compact mobile drawer and reduced motion CSS.');
