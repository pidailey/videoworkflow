export const NOTICE_CATEGORIES=Object.freeze({run_connected:1,stage_completed:2,handoff:4,approval_waiting:8,workflow_complete:16});
export const ALL_NOTICE_CATEGORIES=31;
export const NOTICE_TEMPLATES=Object.freeze({
  run_connected:'**Pidailey Workflow**\nA new workflow run is connected. Open your private Console for details.',
  stage_completed:'**Pidailey Workflow**\nA workflow stage has completed. Open your private Console for details.',
  handoff:'**Pidailey Workflow**\nA workflow handoff is ready for review in your private Console.',
  approval_waiting:'**Pidailey Workflow**\nAn approval is awaiting your review in your private Console.',
  workflow_complete:'**Pidailey Workflow**\nA workflow run is complete. Open your private Console for details.',
  test:'**Pidailey Workflow**\nThis is the notification test you requested. No workflow information is included.'
});
export function snowflake(v){return typeof v==='string'&&/^[1-9][0-9]{16,19}$/.test(v)&&BigInt(v)<=18446744073709551615n}
export function nonce(v){return typeof v==='string'&&/^[A-Za-z0-9_-]{22,24}$/.test(v)}
export function validNotice(v){return !!v&&(['category,channelId,guildId,nonce','category,channelId,details,guildId,nonce'].includes(Object.keys(v).sort().join(',')))&&snowflake(v.guildId)&&snowflake(v.channelId)&&nonce(v.nonce)&&typeof v.category==='string'&&Object.hasOwn(NOTICE_TEMPLATES,v.category)&&(!Object.hasOwn(v,'details')||validNoticeDetails(v.details,v.category))}

// This is a deliberately closed wire schema. Never pass a run object, topic,
// report, raw actor identity, URL, or user-supplied embed/text to the bot.
const steps=Object.freeze({'01-reference':'Reference','02-research':'Research','03-hooks':'Hooks','04-script':'Script','05-critic':'Critic','06-art':'Art','07-voice':'Voice','08-motion':'Motion','09-render-qa':'Render / QA','10-package':'Packaging','11-quality-check':'Quality check','12-upload':'Upload','02-voiceover':'Voiceover','03-production':'Production','04-upload':'Upload'});
const agents=new Set(['Gemini','ChatGPT','Claude','Muse']);
const states=new Set(['pending','claimed','blocked']);
const waits=new Set(['Confirm topic after intake','Choose rendering backend','Final approval required','Topic approval required','Storyline approval required']);
const exact=(x,k)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(i=>Object.hasOwn(x,i));
const step=x=>typeof x==='string'&&Object.hasOwn(steps,x);
const agent=x=>x===null||agents.has(x);
const done=x=>exact(x,['step','agent'])&&step(x.step)&&agent(x.agent)&&x.agent!==null;
const next=x=>x===null||exact(x,['step','agent','state','ready'])&&step(x.step)&&agent(x.agent)&&states.has(x.state)&&typeof x.ready==='boolean'&&(!x.ready||x.state==='pending'&&x.agent!==null);
const owner=x=>x===null||exact(x,['username'])&&typeof x.username==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{2,31}$/.test(x.username);
export function validNoticeDetails(d,category){
 return exact(d,['schema','run','format','revision','total','completed','stage','next','waiting','owner'])&&d.schema===1&&typeof d.run==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(d.run)&&['short','video','clip'].includes(d.format)&&Number.isSafeInteger(d.revision)&&d.revision>=1&&([7,12].includes(d.total)||d.format==='short'&&d.total===4)&&Array.isArray(d.completed)&&d.completed.length<=d.total&&d.completed.every(done)&&new Set(d.completed.map(x=>x.step)).size===d.completed.length&&
 (d.stage===null||step(d.stage)&&d.completed.some(x=>x.step===d.stage))&&next(d.next)&&(!d.next||!d.completed.some(x=>x.step===d.next.step))&&(d.waiting===null||waits.has(d.waiting))&&owner(d.owner)&&
 (category!=='stage_completed'&&category!=='workflow_complete'||d.stage!==null)&&(category!=='workflow_complete'||d.completed.length===d.total&&d.next===null)&&category!=='test'&&(d.total!==4||[...d.completed,...(d.next?[d.next]:[])].every(x=>Object.hasOwn({'01-reference':'ChatGPT','02-voiceover':'Gemini','03-production':'ChatGPT','04-upload':'Claude'},x.step)&&(x.agent===null||x.agent===({'01-reference':'ChatGPT','02-voiceover':'Gemini','03-production':'ChatGPT','04-upload':'Claude'})[x.step])));
}
const stepName=id=>id.slice(0,2)+' · '+steps[id];
const displayName=a=>a??'Unassigned';
const colors={run_connected:0x8a8a8a,stage_completed:0x36b37e,handoff:0x5791eb,approval_waiting:0xe9b949,workflow_complete:0x36b37e,test:0x8a8a8a};
const titles={run_connected:'Run connected',stage_completed:'Stage completed',handoff:'Agent handoff',approval_waiting:'Approval required',workflow_complete:'Workflow complete',test:'Notification test'};
export function noticeEmbed(n){
 if(!validNotice(n))return null;
 const d=n.details,fields=[];
 if(!d)return {title:titles[n.category],description:n.category==='test'?'This is your requested notification test. No workflow data included.':NOTICE_TEMPLATES[n.category].split('\n')[1],color:colors[n.category],footer:{text:'Pidailey Workflow'}};
 fields.push({name:'Run',value:'`'+d.run+'`',inline:false},{name:'Format',value:d.format.toUpperCase(),inline:true},{name:'Progress',value:d.completed.length+' / '+d.total+' steps · '+Math.round(d.completed.length/d.total*100)+'%',inline:true},{name:'Run owner',value:d.owner?'\`'+d.owner.username+'\`':'Creator not recorded',inline:true});
 if(d.stage){const completed=d.completed.find(x=>x.step===d.stage);fields.push({name:'Completed now',value:stepName(d.stage)+' — '+completed.agent,inline:false})}
 if(d.completed.length)fields.push({name:'Completed steps',value:d.completed.map(x=>'✓ '+stepName(x.step)+' — '+x.agent).join('\n'),inline:false});
 const target=d.next;
 fields.push({name:'Next / handoff',value:target?stepName(target.step)+' — '+displayName(target.agent)+'\n'+(d.waiting??(target.state==='claimed'?'In progress':target.state==='blocked'?'Blocked':target.ready?'Ready for assigned agent':target.agent===null?'Owner assignment required':'Awaiting prerequisites or assignment authorization')):'Run complete',inline:false});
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
