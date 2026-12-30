// Pure public renderer-control validation. Keep byte-identical in both Worker packages.
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const own=(v,k)=>Object.hasOwn(v,k);
const exact=(v,keys)=>plain(v)&&Object.keys(v).length===keys.length&&keys.every(k=>own(v,k));
const range=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const fail=()=>{throw Error('Invalid creative run projection')};
const nonzero=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v)&&!/^0+$/.test(v);
const STYLE=/^style-[a-f0-9]{16}$/;
const MOTION=/^motion-[a-f0-9]{16}$/;
const COLOR=/^#[0-9A-F]{6}$/;
const modes=['default','saved','original','reference'];
const full=['mode','presets','captionPreset','palette','caption','beatSeconds','zoom','pan','transitions','composition'];
const transitionKeys=['cut','jump','flash','fade','dissolve','wipe','other'];
const compositionKeys=['luma','contrast','saturation','edgeDensity','edgeX','edgeY'];
const validID=(v,re)=>typeof v==='string'&&re.exec(v)?.[0]===v;
export function projectCreative(v){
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
export function projectSavedStyleControls(v){
 if(v?.mode!=='default')fail();
 return projectCreative(v);
}
export function projectVisualQuality(v,format){
 if(exact(v,['mode','level'])&&v.mode==='effort'&&['low','medium','high'].includes(v.level))return {mode:'effort',level:v.level};
 if(format!=='clip'&&exact(v,['mode','style_id','style_sha256','controls'])&&v.mode==='saved_style'&&nonzero(v.style_id,32)&&nonzero(v.style_sha256,64))return {mode:'saved_style',style_id:v.style_id,style_sha256:v.style_sha256,controls:projectSavedStyleControls(v.controls)};
 fail();
}
