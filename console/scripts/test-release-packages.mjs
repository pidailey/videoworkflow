// Network-free direct-upload package and browser asset regression. Run with
// node --import ./console/scripts/test-workers-runtime.mjs <this file> [checkout].
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,readdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import vm from 'node:vm';

const root=process.argv[2]?resolve(process.argv[2]):fileURLToPath(new URL('../../',import.meta.url));
const files=dir=>readdirSync(dir,{withFileTypes:true}).filter(x=>x.isFile()&&/^[a-z0-9-]+\.js$/.test(x.name)).map(x=>x.name).sort();
const source=dir=>new Map(files(dir).map(name=>[name,readFileSync(join(dir,name),'utf8')]));
const load=(dir,file)=>import(pathToFileURL(join(dir,file)).href);
const directory=mkdtempSync(join(tmpdir(),'pidailey-release-package-'));
const consoleSrc=join(root,'console','worker'),portalSrc=join(root,'portal','worker');
const originals=[source(consoleSrc),source(portalSrc)];
const allBefore=[...originals[0].values(),...originals[1].values()];
const consoleOut=join(directory,'console'),portalOut=join(directory,'workflow');
const origin1='https://console.pidailey.workers.dev',origin2='https://workflow.pidailey.workers.dev';
let outsideRequests=0;
const oldFetch=globalThis.fetch;

// Inspect actual emitted helpers, not a hand-written replica of their output.
function helper(body,name,globals){
 const start=body.indexOf('function '+name+'('),end=body.indexOf('\nfunction ',start+1);
 assert(start>=0&&end>start,'Missing emitted helper '+name);
 return vm.runInNewContext(body.slice(start,end)+'\n'+name,globals);
}
const node=(tag,text)=>({tag,text,dataset:{},attributes:{},children:[],
 setAttribute(name,value){this.attributes[name]=value},
 append(value){this.children.push(value)}});
try{
 globalThis.fetch=async()=>{outsideRequests++;throw Error('Unexpected provider request in static package smoke test')};
 writeFileSync(join(directory,'package.json'),'{"type":"module"}\n');
 const {writeWorkerPackage}=await load(join(root,'console','scripts'),'package-worker.mjs');
 const names=writeWorkerPackage(consoleOut).sort();
 assert.deepEqual(names,[...originals[0].keys(),'style-catalog.js'].sort());
 assert(names.includes('agent-icons.js'));
 assert.deepEqual(files(consoleOut),names);
 for(const [name,text] of originals[0]){
  const expected=name==='studio-client.js'?text.replace(
   "import styleCatalog from '../../codevideo/presets/index.json' with {type:'json'};",
   "import styleCatalog from './style-catalog.js';"):text;
  assert.equal(readFileSync(join(consoleOut,name),'utf8'),expected,'Console upload bytes '+name);
 }
 const packedCatalog=(await load(consoleOut,'style-catalog.js')).default;
 assert.deepEqual(packedCatalog,JSON.parse(readFileSync(join(root,'codevideo','presets','index.json'),'utf8')));
 // Portal is a flat module Worker; direct uploads include every source module,
 // preserving exact content. Import the isolated output to validate all actual
 // transitive imports, re-exports and Cloudflare RPC named entrypoints.
 mkdirSync(portalOut);
 for(const [name,text] of originals[1])writeFileSync(join(portalOut,name),text,{flag:'wx'});
 assert(files(portalOut).includes('agent-icons.js'));
 assert.deepEqual(files(portalOut),[...originals[1].keys()]);
 assert.deepEqual([...source(portalOut).values()],[...originals[1].values()]);
 // The workers ship independently; maintain one exact pure validator contract.
 assert.equal(readFileSync(join(consoleOut,'visual-quality-projection.js'),'utf8'),readFileSync(join(portalOut,'visual-quality-projection.js'),'utf8'),'Visual quality validator parity');
 const con=await load(consoleOut,'index.js'),port=await load(portalOut,'index.js');
 assert.equal(typeof con.default.fetch,'function');assert.equal(typeof port.default.fetch,'function');
 assert.equal(typeof con.WorkflowSharedRuns,'function');assert.equal(typeof con.ArtifactRunResolver,'function');

 const consoleClient=(await load(consoleOut,'studio-client.js')).client;
 const portalClient=(await load(portalOut,'page.js')).client;
 // Syntax-check the actual packaged browser scripts without executing browser
 // globals. The targeted icon helpers below are separately executed.
 assert.doesNotThrow(()=>new Function(consoleClient));
 assert.doesNotThrow(()=>new Function(portalClient));
 const renderConsole=helper(consoleClient,'assignmentIdentity',{esc:x=>String(x??''),agentLabel:helper(consoleClient,'agentLabel',{})});
 const renderPortal=helper(portalClient,'assignmentAgentMark',{make:node,canonicalAgent:helper(portalClient,'canonicalAgent',{})});
 const endpoints=[[con.default,origin1,{}],[port.default,origin2,{WORKFLOW_ORIGIN:origin2}]];
 for(const [agent,slug] of [['Gemini','gemini'],['ChatGPT','chatgpt'],['Claude','claude'],['Muse','muse'],['Muse/Subhajit','muse']]){
  const path='/agent-icons/'+slug+'.png';
  const markup=renderConsole(agent),mark=renderPortal(agent);
  assert(markup.includes('src="'+path+'"')&&!markup.includes('https://')&&!markup.includes('Muse/Subhajit'));
  assert.equal(mark.children.length,1);assert.equal(mark.children[0].tag,'img');assert.equal(mark.children[0].attributes.src,path);
  const bytes=[];
  for(const [worker,origin,env] of endpoints){
   const r=await worker.fetch(new Request(origin+path),env);
   assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/png');
   assert.equal(r.headers.get('cross-origin-resource-policy'),'same-origin');
   assert.equal(r.headers.get('cache-control'),'public,max-age=86400');
   const b=Buffer.from(await r.arrayBuffer());assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a');bytes.push(b);
   for(const bad of [new Request(origin+path+'?x=1'),new Request(origin+path,{method:'POST'})])
    assert.equal((await worker.fetch(bad,env)).status,404);
  }
  assert.deepEqual(bytes[0],bytes[1],'Both upload packages serve identical static PNG');
 }
 for(const agent of ['Unassigned','unexpected']){
  assert(!renderConsole(agent).includes('<img'),agent);
  assert.equal(renderPortal(agent).children.length,0,agent);
 }
 for(const client of [consoleClient,portalClient]){
  assert(!/https?:\/\/[^\s"'<>]*(?:s2\/favicons|gstatic\.com\/lamda|claude\.com\/icon\.png|chatgpt\.com\/cdn\/assets[^\s"'<>]*favicon)/i.test(client),'External provider icon URL in emitted client');
 }
 assert.equal(outsideRequests,0);
 assert.deepEqual([...source(consoleSrc).values(),...source(portalSrc).values()],allBefore,'Packager must not change source');
 console.log('Verified exact independent upload modules, browser script syntax, local provider icon paths and static responses without outbound requests.');
 console.log(JSON.stringify({ConsoleModules:names.length,PortalModules:files(portalOut).length,externalRequests:outsideRequests}));
}finally{
 globalThis.fetch=oldFetch;
 rmSync(directory,{recursive:true,force:true});
}
