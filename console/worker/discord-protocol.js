export const NOTICE_CATEGORIES=Object.freeze({run_connected:1,stage_completed:2,handoff:4,approval_waiting:8,workflow_complete:16,authentication_success:32});
export const ALL_NOTICE_CATEGORIES=63;
export const NOTICE_TEMPLATES=Object.freeze({
  run_connected:'**Pidailey Workflow**\nA new workflow run is connected. Open your private Console for details.',
  stage_completed:'**Pidailey Workflow**\nA workflow stage has completed. Open your private Console for details.',
  handoff:'**Pidailey Workflow**\nA workflow handoff is ready for review in your private Console.',
  approval_waiting:'**Pidailey Workflow**\nAn approval is awaiting your review in your private Console.',
  workflow_complete:'**Pidailey Workflow**\nA workflow run is complete. Open your private Console for details.',
  authentication_success:'**Pidailey Workflow**\nAuthentication successful. A Pidailey sign-in was verified.',
  test:'**Pidailey Workflow**\nThis is the notification test you requested. No workflow information is included.'
});
export function snowflake(v){return typeof v==='string'&&/^[1-9][0-9]{16,19}$/.test(v)&&BigInt(v)<=18446744073709551615n}
export function nonce(v){return typeof v==='string'&&/^[A-Za-z0-9_-]{22,24}$/.test(v)}
export function validNotice(v){return !!v&&(['category,channelId,guildId,nonce','category,channelId,details,guildId,nonce'].includes(Object.keys(v).sort().join(',')))&&snowflake(v.guildId)&&snowflake(v.channelId)&&nonce(v.nonce)&&typeof v.category==='string'&&Object.hasOwn(NOTICE_TEMPLATES,v.category)&&(!Object.hasOwn(v,'details')||validNoticeDetails(v.details,v.category))}

// This is a deliberately closed wire schema. Never pass a run object, topic,
// report, raw actor identity, URL, or user-supplied embed/text to the bot.
// Schema-1 wire histories already carried format and exact graph size.
// Their combination identifies each supported graph without adding fields,
// changing event IDs, reinterpreting old notices, or passing private state.
const shortV7=Object.freeze({'01-reference':'Reference','02-voiceover':'Voiceover','03-production':'Production','04-upload':'Upload'});
const videoTopic=Object.freeze({'01-research':'Research and chaptered story','02-storyboard':'Storyboard and voice brief','03-voiceover':'Chapter voiceover','04-assembly':'Narration review and assembly','05-render':'Render and QA','06-upload':'Upload'});
const videoReference=Object.freeze({'01-reference':'Reference and chaptered production brief','02-voiceover':'Chapter voiceover','03-production':'Narration review, assembly and render','04-upload':'Upload'});
const clipV9=Object.freeze({'01-autoclip':'AutoClip','02-upload':'Upload'});
const shortFixed=Object.freeze({'01-reference':'ChatGPT','02-voiceover':'Gemini','03-production':'ChatGPT','04-upload':'Claude'});
const topicFixed=Object.freeze({'01-research':'Gemini','02-storyboard':'ChatGPT','03-voiceover':'Gemini','04-assembly':'ChatGPT','05-render':'ChatGPT','06-upload':'Claude'});
const clipFixed=Object.freeze({'01-autoclip':'Muse','02-upload':'Claude'});
const graph=(format,total,route=undefined)=>{
 if(route!==undefined){
  if(format==='short'&&total===4&&['topic','reference'].includes(route))return {labels:shortV7,fixed:shortFixed,formatLabel:route==='topic'?'Short (Topic)':'Short (Reference)'};
  if(format==='video'&&total===6&&route==='topic')return {labels:videoTopic,fixed:topicFixed,formatLabel:'Long (Topic)'};
  if(format==='video'&&total===4&&route==='reference')return {labels:videoReference,fixed:shortFixed,formatLabel:'Long (Reference)'};
  if(format==='clip'&&total===2&&route===null)return {labels:clipV9,fixed:clipFixed,formatLabel:'Clip'};
  return null;
 }
 if(format==='short'&&total===4)return {labels:shortV7,fixed:shortFixed,formatLabel:'SHORT'};
 if(format==='video'&&total===6)return {labels:videoTopic,fixed:topicFixed,formatLabel:'VIDEO · TOPIC'};
 if(format==='video'&&total===4)return {labels:videoReference,fixed:shortFixed,formatLabel:'VIDEO · REFERENCE'};
 if(format==='clip'&&total===2)return {labels:clipV9,fixed:clipFixed,formatLabel:'CLIP · AUTOCLIP'};
 return null;
};
const steps=Object.freeze({...shortV7,...videoTopic,...videoReference,...clipV9});
export function noticeStepLabel(format,total,id,route=undefined){
 const labels=graph(format,total,route)?.labels;
 return labels&&typeof id==='string'&&Object.hasOwn(labels,id)?labels[id]:null;
}
const agents=new Set(['Gemini','ChatGPT','Claude','Muse']);
const states=new Set(['pending','claimed','blocked']);
const waits=new Set(['Confirm topic after intake','Internal Hardware approval required','Final approval required','Topic approval required','Storyline approval required']);
const exact=(x,k)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(i=>Object.hasOwn(x,i));
const step=x=>typeof x==='string'&&Object.hasOwn(steps,x);
const agent=x=>x===null||agents.has(x);
const done=x=>exact(x,['step','agent'])&&step(x.step)&&agent(x.agent)&&x.agent!==null;
const next=x=>x===null||exact(x,['step','agent','state','ready'])&&step(x.step)&&agent(x.agent)&&states.has(x.state)&&typeof x.ready==='boolean'&&(!x.ready||x.state==='pending'&&x.agent!==null);
const owner=x=>x===null||exact(x,['username'])&&typeof x.username==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{2,31}$/.test(x.username);
// Exact public catalog labels for the private standalone sender; fixture checks parity.
const genericCatalog=Object.freeze({"builder":["Universal Workflow Builder",["Discover requirements","Design DAG","Validate definition","Approve template"]],"software":["Software Engineering",["Triage change","Design solution","Implement change","Test and review","Release approval"]],"research":["Deep Research",["Research scope","Collect sources","Analyze evidence","Independent verification","Synthesize report"]],"projects":["Project Management",["Scope project","Plan work","Coordinate delivery","Review evidence","Accept handoff"]],"orchestration":["Agent Orchestration",["Decompose tasks","Schedule handoffs","Authorize execution","Verify receipts","Collect outputs"]],"data-analysis":["Data Analysis",["Inventory data","Prepare data","Analyze dataset","Validate results","Report insights"]],"security":["Defensive Security Audit",["Confirm authorized scope","Verify authorization","Defensive review","Plan remediation","Verify mitigations"]],"knowledge":["Knowledge Management",["Inventory sources","Classify knowledge","Curate entries","Verify entries","Approve distribution"]],"design":["UI/UX Design",["Discover requirements","Wireframe","Build prototype","Test usability","Design approval"]],"business-intelligence":["Business Intelligence",["Define KPIs","Prepare sources","Model KPIs","Build dashboard","Verify dashboard"]],"marketing":["Marketing Campaigns",["Develop strategy","Prepare creative","Design measurement","Review campaign","Launch approval"]],"documents":["Document Generation",["Gather requirements","Draft content","Format deliverable","Proofread and verify","Approve distribution"]],"game-development":["Game Development",["Define feature","Develop feature","Optimize runtime","Playtest and QA","Release approval"]],"support":["Customer Support",["Triage case","Diagnose issue","Draft resolution","Review send or escalation","Record outcome"]],"social-media":["Social Media",["Plan content","Produce content","Review content","Approve publication","Measure results"]],"audio":["Audio Production",["Plan audio","Create audio","Edit and mix","Quality check","Approve delivery"]],"education":["Education",["Assess learning goals","Plan lesson","Create materials","Evaluate learning","Review learning package"]],"seo":["SEO Optimization",["Baseline audit","Research opportunities","Prepare recommendations","Validate changes","Approve implementation"]],"localization":["Translation & Localization",["Define localization brief","Translate content","Review localization","Language QA","Approve localized deliverable"]],"productivity":["Personal Productivity",["Capture work","Prioritize tasks","Prepare next actions","Review external actions","Review progress"]]});
function validGenericDetails(d,category){
 if(!exact(d,['schema','pipeline','custom','revision','completed','total','stage','next','waiting'])||d.schema!==3||typeof d.pipeline!=='string'||!Object.hasOwn(genericCatalog,d.pipeline)||typeof d.custom!=='boolean'||d.custom&&d.pipeline!=='builder'||!Number.isSafeInteger(d.revision)||d.revision<1||d.revision>1000||!Number.isInteger(d.total)||d.total<1||d.total>24||!d.custom&&d.total!==genericCatalog[d.pipeline][1].length||typeof d.waiting!=='boolean'||!Array.isArray(d.completed)||d.completed.length>d.total)return false;
 const position=v=>Number.isInteger(v)&&v>=1&&v<=d.total;
 if(!d.completed.every(x=>exact(x,['step','agent'])&&position(x.step)&&agents.has(x.agent))||new Set(d.completed.map(x=>x.step)).size!==d.completed.length)return false;
 if(d.stage!==null&&(!position(d.stage)||!d.completed.some(x=>x.step===d.stage)))return false;
 if(d.next!==null&&(!exact(d.next,['step','agent','state','ready'])||!position(d.next.step)||d.completed.some(x=>x.step===d.next.step)||!agent(d.next.agent)||!states.has(d.next.state)||typeof d.next.ready!=='boolean'||d.next.ready&&(d.next.agent===null||d.next.state!=='pending')))return false;
 if(d.waiting&&d.next===null)return false;
 if((category==='stage_completed'||category==='workflow_complete')&&d.stage===null||category==='workflow_complete'&&(d.completed.length!==d.total||d.next!==null))return false;
 return true;
}
// Cloudflare's coarse request.cf values are the only source admitted by the
// auth producers. Never accept IPs, coordinates, headers, raw actor IDs or
// arbitrary Discord markdown. Preserve Unicode place names without controls.
const place=v=>typeof v==='string'&&v===v.trim()&&v===v.normalize('NFC')&&[...v].length<=64&&/^\p{L}[\p{L}\p{M} .’'-]*$/u.test(v);
const countryCode=v=>typeof v==='string'&&/^[A-Z]{2}$/.test(v);
const emailAddress=v=>typeof v==='string'&&v.length<=254&&v===v.trim().toLowerCase()&&/^[a-z0-9._%+~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(v)&&!v.split('@')[0].startsWith('.')&&!v.split('@')[0].endsWith('.')&&!v.includes('..');
export function authNoticeLocation(cf,verifiedEmail=null){
 const clean=v=>{const n=typeof v==='string'?v.trim().normalize('NFC'):null;return place(n)?n:null};
 const email=typeof verifiedEmail==='string'?verifiedEmail.trim().toLowerCase():null;
 return {schema:4,city:clean(cf?.city),country:countryCode(cf?.country)?cf.country:null,email:emailAddress(email)?email:null}
}
function validAuthLocation(d){
 return exact(d,['schema','city','country','email'])&&d.schema===4&&(d.city===null||place(d.city))&&(d.country===null||countryCode(d.country))&&(d.email===null||emailAddress(d.email));
}
export function validNoticeDetails(d,category){
 if(!d||category==='test')return false;
 if(category==='authentication_success')return validAuthLocation(d);
 if(d.schema===3)return validGenericDetails(d,category);
 const keys=['schema','run','format','revision','total','completed','stage','next','waiting','owner'];
 if(d.schema===2){keys.push('route');if(!Object.hasOwn(d,'route')||d.route===undefined)return false}else if(d.schema!==1)return false;
 const shape=graph(d.format,d.total,d.schema===2?d.route:undefined);
 return exact(d,keys)&&typeof d.run==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(d.run)&&['short','video','clip'].includes(d.format)&&Number.isSafeInteger(d.revision)&&d.revision>=1&&!!shape&&Array.isArray(d.completed)&&d.completed.length<=d.total&&d.completed.every(done)&&new Set(d.completed.map(x=>x.step)).size===d.completed.length&&
 (d.stage===null||step(d.stage)&&d.completed.some(x=>x.step===d.stage))&&next(d.next)&&(!d.next||!d.completed.some(x=>x.step===d.next.step))&&(d.waiting===null||waits.has(d.waiting))&&owner(d.owner)&&
 (category!=='stage_completed'&&category!=='workflow_complete'||d.stage!==null)&&(category!=='workflow_complete'||d.completed.length===d.total&&d.next===null)&&category!=='test'&&[...d.completed,...(d.next?[d.next]:[])].every(x=>{
  const {labels,fixed}=shape;
  return Object.hasOwn(labels,x.step)&&(!fixed||x.agent===null||x.agent===fixed[x.step]);
 });
}
const stepName=(d,id)=>id.slice(0,2)+' · '+noticeStepLabel(d.format,d.total,id,d.schema===2?d.route:undefined);
const displayName=a=>a??'Unassigned';
const colors={run_connected:0x8a8a8a,stage_completed:0x36b37e,handoff:0x5791eb,approval_waiting:0xe9b949,workflow_complete:0x36b37e,authentication_success:0x36b37e,test:0x8a8a8a};
const titles={run_connected:'Run connected',stage_completed:'Stage completed',handoff:'Agent handoff',approval_waiting:'Approval required',workflow_complete:'Workflow complete',authentication_success:'Authentication successful',test:'Notification test'};
export function noticeEmbed(n){
 if(!validNotice(n))return null;
 const d=n.details,fields=[];
 if(!d)return {title:titles[n.category],description:n.category==='test'?'This is your requested notification test. No workflow data included.':NOTICE_TEMPLATES[n.category].split('\n')[1],color:colors[n.category],footer:{text:'Pidailey Workflow'}};
 if(n.category==='authentication_success'){
  // Resolve region codes using a local locale table only; never geocode or
  // make an external search. The wire still carries only the trusted code.
  let country=d.country;if(country)try{country=new Intl.DisplayNames(['en'],{type:'region'}).of(country)||country}catch{}
  const parts=[d.city,country].filter(Boolean).filter((x,i,a)=>a.indexOf(x)===i);
  if(d.email!==null)fields.push({name:'Email',value:'`'+d.email+'`',inline:false});
  fields.push({name:'Location',value:parts.length?parts.join(', '):'Location unavailable',inline:false});
  return {title:titles[n.category],description:NOTICE_TEMPLATES[n.category].split('\n')[1],color:colors[n.category],fields,footer:{text:'Pidailey Workflow'}};
 }
 if(d.schema===3){
  const [label,labels]=genericCatalog[d.pipeline],stepLabel=n=>d.custom?'Stage '+n:String(n).padStart(2,'0')+' · '+labels[n-1];
  fields.push({name:'Workflow',value:label,inline:false},{name:'Progress',value:d.completed.length+' / '+d.total+' stages · '+Math.round(d.completed.length/d.total*100)+'%',inline:true});
  if(d.stage!==null){const done=d.completed.find(x=>x.step===d.stage);fields.push({name:'Completed now',value:stepLabel(done.step)+' — '+done.agent,inline:false})}
  if(d.completed.length)fields.push({name:'Completed steps',value:d.completed.map(x=>'✓ '+stepLabel(x.step)+' — '+x.agent).join('\n'),inline:false});
  const target=d.next;
  fields.push({name:'Next / handoff',value:target?stepLabel(target.step)+' — '+displayName(target.agent)+'\n'+(d.waiting?'Approval required':target.state==='claimed'?'In progress':target.state==='blocked'?'Blocked':target.ready?'Ready for assigned agent':target.agent===null?'Owner assignment required':'Awaiting prerequisites or assignment authorization'):d.completed.length===d.total?'Run complete':'Awaiting prerequisites',inline:false});
  return {title:titles[n.category],color:colors[n.category],fields,footer:{text:'Pidailey Workflow · Revision '+d.revision}};
 }
 fields.push({name:'Run',value:'`'+d.run+'`',inline:false},{name:'Format',value:graph(d.format,d.total,d.schema===2?d.route:undefined).formatLabel,inline:true},{name:'Progress',value:d.completed.length+' / '+d.total+' steps · '+Math.round(d.completed.length/d.total*100)+'%',inline:true},{name:'Run owner',value:d.owner?'\`'+d.owner.username+'\`':'Creator not recorded',inline:true});
 if(d.stage){const completed=d.completed.find(x=>x.step===d.stage);fields.push({name:'Completed now',value:stepName(d,d.stage)+' — '+completed.agent,inline:false})}
 if(d.completed.length)fields.push({name:'Completed steps',value:d.completed.map(x=>'✓ '+stepName(d,x.step)+' — '+x.agent).join('\n'),inline:false});
 const target=d.next;
 fields.push({name:'Next / handoff',value:target?stepName(d,target.step)+' — '+displayName(target.agent)+'\n'+(d.waiting??(target.state==='claimed'?'In progress':target.state==='blocked'?'Blocked':target.ready?'Ready for assigned agent':target.agent===null?'Owner assignment required':'Awaiting prerequisites or assignment authorization')):'Run complete',inline:false});
 return {title:titles[n.category],color:colors[n.category],fields,footer:{text:'Pidailey Workflow · Revision '+d.revision}};
}

// Discord Components V2 gives an email-like container with a status accent
// and separated text sections, without external images or embeds/links.
export function noticeCard(n){
 const card=noticeEmbed(n);if(!card)return null;
 const text=content=>({type:10,content});
 const children=[text('### PIDAILEY WORKFLOW\n# '+card.title),{type:14,divider:true,spacing:1}];
 if(card.description)children.push(text(card.description));
 for(const f of card.fields||[])children.push(text('**'+f.name+'**\n'+f.value));
 children.push({type:14,divider:true,spacing:1},text('-# '+card.footer.text));
 return {flags:32768,components:[{type:17,accent_color:card.color,components:children}]};
}
