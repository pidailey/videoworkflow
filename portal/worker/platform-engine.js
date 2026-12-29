// Deterministic account-private services. No network, model, connector, code
// evaluation or native Video controller is invoked by a service definition.
export class ServiceError extends Error {
  constructor(message,status=400){super(message);this.status=status}
}
const fail=(message,status)=>{throw new ServiceError(message,status)};
const own=(o,k)=>Object.hasOwn(o,k);
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const simple=v=>v===null||typeof v==='boolean'||typeof v==='string'||(typeof v==='number'&&Number.isFinite(v));
const utf8=s=>new TextEncoder().encode(s).length;
const MAX_STEPS=12,MAX_INPUT=16384,MAX_SINGLE=24576,MAX_STATE=65536;
export const exact=(v,required,optional=[])=>record(v)&&required.every(k=>own(v,k))&&Object.keys(v).every(k=>required.includes(k)||optional.includes(k));
const safeKey=k=>typeof k==='string'&&k.length>0&&k.length<=80&&!['__proto__','constructor','prototype'].includes(k)&&!/[\u0000-\u001f\u007f]/u.test(k);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_]{0,31}$/.test(x)&&x!=='input'&&safeKey(x);
export function canonical(value){
  if(value===null||typeof value!=='object')return JSON.stringify(value);
  return Array.isArray(value)?'['+value.map(canonical).join(',')+']':'{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
}
export function validateValue(v,max=MAX_INPUT){
  let budget=2300;
  function walk(x,depth){
    if(--budget<0||depth>12)fail('Input is too deeply nested or complex.');
    if(simple(x)){if(typeof x==='string'&&x.length>max)fail('Text is too large.');return}
    if(!record(x)&&!Array.isArray(x))fail('Input must be valid JSON.');
    if(Array.isArray(x)){if(x.length>512)fail('Too many rows.');for(const y of x)walk(y,depth+1);return}
    const keys=Object.keys(x);if(keys.length>80||keys.some(k=>!safeKey(k)))fail('Invalid field names.');for(const k of keys)walk(x[k],depth+1);
  }
  walk(v,0);
  if(utf8(JSON.stringify(v))>max)fail('Input or output exceeds its size limit.');
  return v;
}
export const SERVICES=Object.freeze([
  {id:'text.stats',label:'Text statistics',description:'Count words, Unicode characters and lines.',input:'text',example:{input:'Hello world'}},
  {id:'json.project',label:'Select columns',description:'Select named fields from a list of records.',input:'records',example:{input:[{name:'Ada',city:'Kolkata'}],options:{fields:['name']}}},
  {id:'json.csv',label:'Convert to CSV',description:'Convert records to CSV with spreadsheet-safe text.',input:'records',example:{input:[{name:'Ada',total:7}],options:{fields:['name','total']}}},
  {id:'text.sha256',label:'Text checksum',description:'Compute a SHA-256 checksum of UTF-8 text.',input:'text',example:{input:'Hello world'}},
  {id:'json.format',label:'Format JSON',description:'Format a JSON value as readable text.',input:'json',example:{input:{ready:true}}}
]);
const validServices=new Set(SERVICES.map(x=>x.id));
const checkFields=f=>Array.isArray(f)&&f.length>=1&&f.length<=32&&f.every(safeKey)&&new Set(f).size===f.length;
function normalizeOptions(service,opts){
  if(opts===undefined)opts={};
  if(!exact(opts,[],['fields']))fail('Invalid service options.');
  if(service==='json.project'&&!own(opts,'fields'))fail('Choose at least one field.');
  if(own(opts,'fields')&&(!['json.project','json.csv'].includes(service)||!checkFields(opts.fields)))fail('Invalid service fields.');
  return own(opts,'fields')?{fields:[...opts.fields]}:{};
}
export function normalizeSpec(v){
  const single=own(v,'service');
  if(!record(v)||single===own(v,'steps'))fail('Choose one service or a step graph.');
  if(!exact(v,['input',single?'service':'steps'],single?['options']:[]))fail('Unrecognized service request field.');
  validateValue(v.input);
  const raw=single?[{id:'result',service:v.service,options:v.options}]:v.steps;
  if(!Array.isArray(raw)||raw.length<1||raw.length>MAX_STEPS)fail('Use 1 to 12 steps.');
  const ids=new Set(),steps=[];
  for(const s of raw){
    if(!exact(s,['id','service'],['options','from','depends_on','when','requires_approval'])||!id(s.id)||ids.has(s.id)||!validServices.has(s.service))fail('Invalid service or step identifier.');
    ids.add(s.id);
    const from=s.from??'input',deps=s.depends_on??[];
    if(own(s,'from')&&s.from===null||own(s,'depends_on')&&s.depends_on===null)fail('Invalid step dependencies.');
    if(!((typeof from==='string'&&(from==='input'||id(from)))||(Array.isArray(from)&&from.length>=1&&from.length<=MAX_STEPS&&from.every(id)&&new Set(from).size===from.length)))fail('Invalid step input source.');
    if(!Array.isArray(deps)||deps.length>MAX_STEPS||!deps.every(id)||new Set(deps).size!==deps.length)fail('Invalid step dependencies.');
    if(own(s,'requires_approval')&&typeof s.requires_approval!=='boolean')fail('Approval must be true or false.');
    let when=null;if(own(s,'when')){
      if(!exact(s.when,['step','field','equals'])||!id(s.when.step)||!safeKey(s.when.field)||!simple(s.when.equals))fail('Invalid condition.');
      validateValue(s.when.equals,1024);when=s.when;
    }
    const links=[...new Set([...deps,...(from==='input'?[]:Array.isArray(from)?from:[from]),...(when?[when.step]:[])])].sort();
    steps.push({id:s.id,service:s.service,options:normalizeOptions(s.service,s.options),from,depends_on:links,when,requires_approval:s.requires_approval===true});
  }
  const ready=new Set();
  while(ready.size<steps.length){const wave=steps.filter(s=>!ready.has(s.id)&&s.depends_on.every(d=>ready.has(d)));
    if(!wave.length)fail('Step graph contains an unknown dependency or cycle.');for(const s of wave)ready.add(s.id)}
  return {version:1,input:v.input,steps};
}
function csvCell(x){
  if(!simple(x))fail('CSV cells must be text, numbers, booleans or null.');
  let s=x===null?'':String(x);
  if(typeof x==='string'&&(/^[\t\r\n]/u.test(s)||/^[\s\uFEFF]*[=+\-@＝＋－＠]/u.test(s)))s="'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
}
async function execute(service,input,options){
  if(service==='text.sha256'){
    if(typeof input!=='string')fail('Text checksum needs a text value.');
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input))),b=>b.toString(16).padStart(2,'0')).join('');
  }
  if(service==='text.stats'){
    if(typeof input!=='string')fail('Text statistics needs a text value.');
    return {words:input.trim()?input.trim().split(/\s+/u).length:0,characters:[...input].length,lines:input?input.split(/\r\n|\r|\n/u).length:0};
  }
  if(service==='json.format')return JSON.stringify(input,null,2);
  if(!Array.isArray(input)||input.length>512||!input.every(record))fail('This service needs a list of records.');
  const fields=options.fields||Object.keys(input[0]||{});
  if(!checkFields(fields))fail('Choose between 1 and 32 named fields.');
  if(service==='json.project')return input.map(row=>Object.fromEntries(fields.map(k=>[k,own(row,k)?row[k]:null])));
  if(service==='json.csv'){
    const lines=[fields.map(csvCell).join(',')];let size=utf8(lines[0])+2;
    for(const row of input){const line=fields.map(k=>csvCell(own(row,k)?row[k]:null)).join(',');size+=utf8(line)+2;if(size>MAX_SINGLE)fail('CSV output exceeds its size limit.');lines.push(line)}
    return lines.join('\r\n');
  }
  fail('Unknown service.');
}
export async function advance(spec,previous={},approved=[]){
  const state={...previous};
  for(const step of spec.steps)if(!state[step.id])state[step.id]={status:'pending'};
  while(true){
    const runnable=[];let progressed=false;
    for(const s of spec.steps){
      if(!['pending','waiting_approval'].includes(state[s.id].status)||!s.depends_on.every(d=>['completed','skipped'].includes(state[d].status)))continue;
      if(s.depends_on.some(d=>state[d].status==='skipped')||(s.when&&(!record(state[s.when.step].output)||!own(state[s.when.step].output,s.when.field)||state[s.when.step].output[s.when.field]!==s.when.equals))){state[s.id]={status:'skipped'};progressed=true;continue}
      if(s.requires_approval&&!approved.includes(s.id)){state[s.id]={status:'waiting_approval'};continue}
      runnable.push(s);
    }
    // Independent native async operations (e.g. digest) may overlap up to four
    // at a time. CPU-bound JavaScript stays on the Worker's single event loop.
    for(let start=0;start<runnable.length;start+=4){
      const wave=runnable.slice(start,start+4);
      const outs=await Promise.all(wave.map(async s=>{
        try{
          const input=s.from==='input'?spec.input:Array.isArray(s.from)?Object.fromEntries(s.from.map(k=>[k,state[k].output])):state[s.from].output;
          return {status:'completed',output:validateValue(await execute(s.service,input,s.options),MAX_SINGLE)};
        }catch(e){if(!(e instanceof ServiceError))throw e;return {status:'failed',error:e.message}}
      }));
      let failed=false;
      for(let i=0;i<wave.length;i++){
        const k=wave[i].id;state[k]=outs[i];
        if(utf8(JSON.stringify(state))>MAX_STATE)state[k]={status:'failed',error:'Combined outputs exceed their size limit.'};
        if(state[k].status==='failed')failed=true;
      }
      if(failed)return {status:'failed',state};progressed=true;
    }
    if(!progressed)break;
  }
  return {status:spec.steps.every(s=>['completed','skipped'].includes(state[s.id].status))?'completed':'waiting_approval',state};
}
export function finalOutput(steps,state,status){
  if(status!=='completed')return null;
  const dependencies=new Set(steps.flatMap(s=>s.depends_on));const sinks=steps.filter(s=>!dependencies.has(s.id));
  const get=s=>state[s.id].status==='completed'?state[s.id].output:null;
  return sinks.length===1?get(sinks[0]):Object.fromEntries(sinks.map(s=>[s.id,get(s)]));
}
