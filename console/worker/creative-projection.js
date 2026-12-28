// Public digest validation only: no credentials, HMAC or execution authority.
// Synchronous so the same immutable projection also validates stored D1 data.
const SHA256_K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
const rr=(x,n)=>(x>>>n)|(x<<(32-n));
export function publicDigest(text){
 const src=new TextEncoder().encode(text);if(src.length>500000)fail();
 const bytes=new Uint8Array(Math.ceil((src.length+9)/64)*64);bytes.set(src);bytes[src.length]=128;
 const dv=new DataView(bytes.buffer);dv.setUint32(bytes.length-4,src.length*8);
 const h=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19],w=new Uint32Array(64);
 for(let i=0;i<bytes.length;i+=64){
  for(let j=0;j<16;j++)w[j]=dv.getUint32(i+j*4);
  for(let j=16;j<64;j++){const a=w[j-15],b=w[j-2];w[j]=(w[j-16]+(rr(a,7)^rr(a,18)^(a>>>3))+w[j-7]+(rr(b,17)^rr(b,19)^(b>>>10)))>>>0}
  let [a,b,c,d,e,f,g,k]=h;
  for(let j=0;j<64;j++){const t1=(k+(rr(e,6)^rr(e,11)^rr(e,25))+((e&f)^(~e&g))+SHA256_K[j]+w[j])>>>0,t2=((rr(a,2)^rr(a,13)^rr(a,22))+((a&b)^(a&c)^(b&c)))>>>0;[a,b,c,d,e,f,g,k]=[(t1+t2)>>>0,a,b,c,(d+t1)>>>0,e,f,g]}
  for(const [j,v] of [a,b,c,d,e,f,g,k].entries())h[j]=(h[j]+v)>>>0;
 }
 return h.map(x=>x.toString(16).padStart(8,'0')).join('');
}
const canon=v=>Array.isArray(v)?'['+v.map(canon).join(',')+']':plain(v)?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}':JSON.stringify(v);
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
const nonzero=(v,n)=>hex(v,n)&&!/^0+$/.test(v);
const integer=(n,min=0)=>Number.isSafeInteger(n)&&n>=min;
const timestamp=s=>typeof s==='string'&&s.length<=40&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(s)&&Number.isFinite(Date.parse(s));
const v5Agents=new Set(['Gemini','ChatGPT','Claude','Muse/Subhajit']);
const v5States=new Set(['pending','claimed','done','blocked','skipped']);
const v5Step=/^(?:0[1-9]|1[0-2])-[a-z][a-z0-9-]{0,40}$/;
const recFields=['agent','source_head','source_revision','selection_revision','input_digest','capability_digest','receipt_sha256','owner_quote_sha256','iat','exp','at'];
const manualRecFields=[...recFields.filter(k=>k!=='capability_digest'),'mode'];
const logFields=['step','policy','to','source_revision','receipt_sha256','at'];
function pinnedManifest(v,presets,step){
 if(!exact(v,['version','revision','catalog_sha256','records','reference_report_sha256','digest'])||v.version!==1||!nonzero(v.revision,40)||!['catalog_sha256','reference_report_sha256','digest'].every(k=>nonzero(v[k],64))||step?.state!=='done'||step.report_sha256!==v.reference_report_sha256||!exact(v.records,['style','motion']))fail();
 const records={};
 for(const kind of ['style','motion']){
  const r=v.records[kind],id=presets[kind],path='codevideo/'+(kind==='style'?'styles':'motion')+'/learned/'+id+'.json';
  if(!exact(r,['id','path','sha256'])||r.id!==id||r.path!==path||!nonzero(r.sha256,64)||id!==kind+'-'+r.sha256.slice(0,16))fail();
  records[kind]={id,path,sha256:r.sha256};
 }
 const core={version:1,revision:v.revision,catalog_sha256:v.catalog_sha256,records,reference_report_sha256:v.reference_report_sha256};
 if(publicDigest(canon(core))!==v.digest)fail();return {...core,digest:v.digest};
}
// v6 moves the mandatory first intake to 01; never reinterpret a v5 journal.
const v6Full=Object.freeze(['01-reference','02-research','03-hooks','04-script','05-critic','06-art','07-voice','08-motion','09-render-qa','10-package','11-quality-check','12-upload']);
const v6Clip=Object.freeze(['01-reference','02-research','04-script','09-render-qa','10-package','11-quality-check','12-upload']);
export function v6StepIds(format){return format==='clip'?v6Clip:(format==='short'||format==='video')?v6Full:[]}
export function v6Graph(format){
 const ids=v6StepIds(format),clip=format==='clip',gates=clip?{'04-script':'topic','10-package':'storyline','12-upload':'final'}:{'03-hooks':'topic','06-art':'storyline','07-voice':'storyline','09-render-qa':'render','10-package':'storyline','12-upload':'final'};
 return ids.map((id,i)=>({id,deps:id==='06-art'?['05-critic','01-reference']:i?[ids[i-1]]:[],gate:gates[id]||null}));
}
function projectManual(run){
 const v6=run.version===6,referenceId=v6?'01-reference':'05-reference';
 if(!plain(run.steps)||!plain(run.manual_assignments)||!exact(run.manual_assignments,Object.keys(run.steps))||!Object.keys(run.steps).length||Object.keys(run.steps).length>12||!integer(run.revision,1)||!['short','video','clip'].includes(run.format)||typeof run.run!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(run.run)||typeof run.topic!=='string'||[...run.topic].length>10000||!plain(run.approvals)||!Array.isArray(run.artifacts)||run.artifacts.length>250)fail();
 if(v6&&(!exact(run.steps,v6StepIds(run.format))||run.steps[referenceId]?.state==='skipped'||!plain(run.intake)))fail();
 const logs=run.assignment_log===undefined?[]:run.assignment_log;if(!Array.isArray(logs)||logs.length>1000||logs.some(x=>!plain(x)))fail();
 const out={run:run.run,topic:run.topic,format:run.format,version:run.version};
 if(run.minutes!==undefined){if(run.minutes!==null&&!range(run.minutes,0,20))fail();out.minutes=run.minutes}
 out.revision=run.revision;out.steps={};out.approvals={};out.manual_assignments={};out.assignment_log=[];
 for(const [k,v] of Object.entries(run.approvals)){if(!['topic','storyline','render','final'].includes(k)||!['pending','approved'].includes(v))fail();out.approvals[k]=v}
 if(run.render_backend!==undefined){if(!['internal','colab','better_colab_mcp'].includes(run.render_backend))fail();out.render_backend=run.render_backend}
 for(const [id,s] of Object.entries(run.steps)){
  if(!validID(id,v5Step)||!plain(s)||!v5States.has(s.state)||v6&&s.state==='skipped')fail();
  const a=run.manual_assignments[id],step={state:s.state};
  if(a!==null){
   const external=a?.mode==='manual_external',fields=external?manualRecFields:recFields,digests=['input_digest','receipt_sha256','owner_quote_sha256',...(external?[]:['capability_digest'])];
   if(!exact(a,fields)||!v5Agents.has(a.agent)||!hex(a.source_head,40)||!digests.every(k=>hex(a[k],64))||!integer(a.source_revision,1)||a.source_revision>run.revision||!integer(a.selection_revision,1)||!integer(a.iat)||!integer(a.exp)||a.exp<=a.iat||a.exp-a.iat>300||!timestamp(a.at))fail();
   const confirmation='Full Access confirmed manual handoff of '+id+' to '+a.agent+' at revision '+a.source_revision;
   if(external&&(a.source_revision>=run.revision||publicDigest(confirmation)!==a.owner_quote_sha256))fail();
   const log=logs.findLast(x=>x.step===id);
   if(!log||log.policy!==(external?'manual-external-v5':'manual-v5')||log.to!==a.agent||log.source_revision!==a.source_revision||log.receipt_sha256!==a.receipt_sha256||log.at!==a.at)fail();
   if(own(log,'quote')){if(typeof log.quote!=='string'||!log.quote.trim()||publicDigest(log.quote)!==a.owner_quote_sha256||(external&&log.quote!==confirmation))fail()}else if(!exact(log,logFields))fail();
   out.manual_assignments[id]=Object.fromEntries(fields.map(k=>[k,a[k]]));
   out.assignment_log.push(Object.fromEntries(logFields.map(k=>[k,log[k]])));
  }else out.manual_assignments[id]=null;
  if(['claimed','done','blocked'].includes(s.state)&&a===null)fail();
  if(['claimed','done'].includes(s.state)&&(typeof s.agent!=='string'||![a.agent,...a.agent.split('/')].some(name=>name.toLowerCase()===s.agent.trim().toLowerCase())))fail();
  if(a!==null)step.agent=a.agent;
  for(const key of ['claimed_at','updated'])if(own(s,key)){if(!timestamp(s[key]))fail();step[key]=s[key]}
  if(own(s,'report_sha256')){if(!hex(s.report_sha256,64))fail();step.report_sha256=s.report_sha256}
  out.steps[id]=step;
 }
 if(run.intake!==undefined){
  const i=run.intake;
  if(!plain(i)||i.version!==(v6?2:1)||typeof i.topic_confirmed!=='boolean'||i.topic_confirmed!==!!run.topic.trim()||!(i.direction_authorized===true||typeof i.direction_authorized==='string'&&i.direction_authorized.trim()))fail();
  if(own(i,'topic_quote')&&(typeof i.topic_quote!=='string'||!i.topic_quote.trim()))fail();
  if(v6&&(!['topic','reference','clip_source'].includes(i.source_kind)||i.source_kind==='reference'&&run.format==='clip'||i.source_kind==='clip_source'&&run.format!=='clip'))fail();
  out.intake={version:i.version,topic_confirmed:i.topic_confirmed,direction_authorized:true,...(v6?{source_kind:i.source_kind}:{})};
 }
 if(run.creative!==undefined){
  if(!['short','video'].includes(run.format)||!plain(run.creative))fail();
  const {style_manifest,...controls}=run.creative;
  const c=projectCreative(controls),ref=out.steps[referenceId];
  if(Object.keys(c).length===1&&['done','skipped'].includes(ref?.state))fail();
  if(style_manifest!==undefined){if(c.mode!=='reference'||!c.presets||!out.intake)fail();c.style_manifest=pinnedManifest(style_manifest,c.presets,ref)}
  else if(out.intake&&c.mode==='reference'&&ref?.state==='done')fail();
  out.creative=c;
 }
 if(v6){
  const intake=out.intake,ref=out.steps[referenceId];
  if(run.format==='clip'&&out.creative!==undefined||run.format!=='clip'&&(!out.creative||(intake.source_kind==='reference')!==(out.creative.mode==='reference')))fail();
  if(ref.state==='done'&&(!ref.report_sha256||intake.source_kind==='topic'&&!intake.topic_confirmed))fail();
  for(const node of v6Graph(run.format))if(node.id!==referenceId&&['claimed','done'].includes(out.steps[node.id].state)&&(!intake.topic_confirmed||node.deps.some(d=>out.steps[d].state!=='done')||node.gate&&out.approvals[node.gate]!=='approved'))fail();
 }
 out.artifacts=run.artifacts.map(a=>{
  if(!plain(a)||typeof a.type!=='string'||!/^[a-z][a-z0-9_]{0,63}$/.test(a.type))fail();
  const x={type:a.type};if(a.verified!==undefined){if(typeof a.verified!=='boolean')fail();x.verified=a.verified}if(a.duration!==undefined){if(a.duration!==null&&!range(a.duration,0,Number.MAX_SAFE_INTEGER))fail();x.duration=a.duration}return x;
 });
 return out;
}

// Only public, bounded renderer controls may cross into the shared run view.
// Any new input shape must be deliberately added here and in exact_snapshot.py.
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const own=(v,k)=>Object.hasOwn(v,k);
const exact=(v,keys)=>plain(v)&&Object.keys(v).length===keys.length&&keys.every(k=>own(v,k));
const range=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const fail=()=>{throw Error('Invalid creative run projection')};
const STYLE=/^style-[a-f0-9]{16}$/;
const MOTION=/^motion-[a-f0-9]{16}$/;
const COLOR=/^#[0-9A-F]{6}$/;
const modes=['default','saved','original','reference'];
const full=['mode','presets','captionPreset','palette','caption','beatSeconds','zoom','pan','transitions','composition'];
const transitionKeys=['cut','jump','flash','fade','dissolve','wipe','other'];
const compositionKeys=['luma','contrast','saturation','edgeDensity','edgeX','edgeY'];
const handoffOwners={Audience:['01','02'],Hook:['02'],Emotion:['02'],Voice:['03','07'],Look:['05'],Character:['06'],Environment:['06'],Promise:['10'],Decision:null,Gap:null};
const validID=(v,re)=>typeof v==='string'&&re.exec(v)?.[0]===v;
function projectCreative(v){
 if(!plain(v)||!modes.includes(v.mode))fail();
 if(v.mode==='reference'&&exact(v,['mode']))return {mode:'reference'};
 if(!exact(v,full)||!exact(v.presets,['style','motion'])||!validID(v.presets.style,STYLE)||!validID(v.presets.motion,MOTION)||!(v.captionPreset==='brand'||validID(v.captionPreset,STYLE)))fail();
 if(!Array.isArray(v.palette)||v.palette.length<2||v.palette.length>6||!v.palette.every(x=>validID(x,COLOR)))fail();
 if(v.caption!==null&&(!exact(v.caption,['baseline','letterHeight'])||!range(v.caption.baseline,0,1)||!range(v.caption.letterHeight,0,.11)))fail();
 if(v.captionPreset==='brand'&&v.caption!==null)fail();
 if(!range(v.beatSeconds,.001,7200)||!range(v.zoom,-.12,.12)||!Array.isArray(v.pan)||v.pan.length!==2||!v.pan.every(x=>range(x,-.07,.07)))fail();
 if(!plain(v.transitions)||!Object.entries(v.transitions).every(([k,n])=>transitionKeys.includes(k)&&Number.isSafeInteger(n)&&n>=1))fail();
 if(!plain(v.composition)||!(Object.keys(v.composition).length===0||exact(v.composition,compositionKeys)&&compositionKeys.every(k=>range(v.composition[k],0,1))))fail();
 return {mode:v.mode,presets:{style:v.presets.style,motion:v.presets.motion},captionPreset:v.captionPreset,palette:[...v.palette],caption:v.caption===null?null:{baseline:v.caption.baseline,letterHeight:v.caption.letterHeight},beatSeconds:v.beatSeconds,zoom:v.zoom,pan:[...v.pan],transitions:Object.fromEntries(transitionKeys.filter(k=>own(v.transitions,k)).map(k=>[k,v.transitions[k]])),composition:Object.fromEntries(compositionKeys.filter(k=>own(v.composition,k)).map(k=>[k,v.composition[k]]))};
}
function projectHandoff(value,step){
 if(!plain(value))fail();
 const out={};for(const [k,v] of Object.entries(value)){
  if(!own(handoffOwners,k)||!(handoffOwners[k]===null||handoffOwners[k].includes(step.slice(0,2)))||typeof v!=='string'||!v.trim()||[...v].length>150)fail();
 }
 for(const k of Object.keys(handoffOwners))if(own(value,k))out[k]=value[k];
 return out;
}
export function projectRunCreative(run){
 if(run.version===5||run.version===6)return projectManual(run);
 if(Number(run.version)>6)fail();
 const has=own(run,'creative')&&run.creative!==undefined;
 const creative=has?projectCreative(run.creative):undefined;
 if(has&&(run.version!==4||!['short','video'].includes(run.format)))fail();
 if(has&&Object.keys(creative).length===1&&['done','skipped'].includes(run.steps?.['05-reference']?.state))fail();
 const out={...run};
 if(has)out.creative=creative;else delete out.creative;
 let steps=run.steps;
 if(plain(steps))for(const [id,step] of Object.entries(steps))if(plain(step)&&own(step,'creative')){
  if(!has)fail();
  if(steps===run.steps)steps={...steps};
  steps[id]={...step,creative:projectHandoff(step.creative,id)};
 }
 if(steps!==run.steps)out.steps=steps;
 return out;
}
