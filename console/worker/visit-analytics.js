// Mirrored in Console. Official GoatCounter browser pixel protocol, without
// executing a third-party script in an authentication or workspace document.
const COUNT='https://subhajit.goatcounter.com/count';
const ASSET='/visit-analytics.js';
const sites=Object.freeze({
 workflow:{origin:'https://workflow.pidailey.workers.dev',title:'Pidailey Workflow'},
 console:{origin:'https://console.pidailey.workers.dev',title:'Pidailey Console'}
});
const optedOut=req=>req.headers.get('DNT')==='1'||req.headers.get('Sec-GPC')==='1';
function allowed(req,site){
 return Object.hasOwn(sites,site)&&req.method==='GET'&&new URL(req.url).origin===sites[site].origin
}
function script(site){
 const {origin,title}=sites[site];
 const target=COUNT+'?p='+encodeURIComponent('/'+site)+'&t='+encodeURIComponent(title);
 // Values are static source constants. No current URL, referrer, page title,
 // screen, user inputs, cookies, identifiers or dynamic query parameters.
 return `(()=>{try{
  if(location.origin!==${JSON.stringify(origin)}||window!==window.top||navigator.webdriver||navigator.globalPrivacyControl===true||['1','yes'].includes(navigator.doNotTrack)||window.doNotTrack==='1')return;
  function visit(){if(document.hidden||document.prerendering||window.__pidaileyVisitCounted)return;
   window.__pidaileyVisitCounted=true;
   document.removeEventListener('visibilitychange',visit);document.removeEventListener('prerenderingchange',visit);
   try{void fetch(${JSON.stringify(target)},{method:'GET',mode:'no-cors',credentials:'omit',referrerPolicy:'no-referrer',redirect:'follow',cache:'no-store',keepalive:true}).catch(()=>{})}catch{}
  }
  if(document.hidden||document.prerendering){document.addEventListener('visibilitychange',visit);document.addEventListener('prerenderingchange',visit)}else visit()
 }catch{}})();`;
}
export function visitPage(req,site,html,headers){
 const h=new Headers(headers);
 if(allowed(req,site)&&!optedOut(req)){
  const csp=h.get('content-security-policy');
  if(csp?.includes("connect-src 'self';")&&html.includes('</head>')){
   h.set('content-security-policy',csp.replace("connect-src 'self';","connect-src 'self' "+COUNT+";"));
   h.set('referrer-policy','no-referrer');
   html=html.replace('</head>','<script src="'+ASSET+'" defer></script></head>')
  }
 }
 return new Response(html,{headers:h});
}
export function visitAsset(req,site,headers){
 const u=new URL(req.url);
 if(u.pathname!==ASSET)return null;
 if(!allowed(req,site)||u.search)return new Response(null,{status:404,headers});
 const h=new Headers(headers);h.set('content-type','application/javascript;charset=utf-8');h.set('cache-control','no-store');
 return new Response(script(site),{headers:h});
}
