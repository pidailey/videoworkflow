// Identical UI for independently packaged Portal/Console Workers. Keep mirrored.
export function createAdminGrants({doc,scope,read,write}){
 let generation=0,identity='',panel=null;
 const el=(tag,txt,cls)=>{const n=doc.createElement(tag);if(txt!=null)n.textContent=String(txt);if(cls)n.className=cls;return n};
 function clear(){generation++;identity='';panel=null}
 function mount(host,force=false){
  const key=scope();if(!key){clear();host.replaceChildren();return}
  if(!force&&panel&&key===identity){if(panel.parentNode!==host)host.replaceChildren(panel);return}
  clear();identity=key;const n=generation;panel=el('section',null,'pd-desk pd-content');host.replaceChildren(panel);const area=panel,owns=()=>n===generation&&key===scope()&&area.isConnected;
  const title=el('h2','Administrators'),status=el('p','Loading accounts…','pd-note');status.setAttribute('role','status');const list=el('div',null,'pd-list'),more=el('button','More accounts','btn');more.type='button';more.hidden=true;area.append(title,status,list,more);let busy=false;
  function repaint(rows,append){if(!append)list.replaceChildren();for(const r of rows){if(!r||typeof r.id!=='string'||typeof r.email!=='string'||!['owner','admin','user'].includes(r.platform_role)||!Number.isSafeInteger(r.revision))continue;const line=el('div',null,'pd-row'),person=el('span',r.email,'pd-row-text'),badge=el('span',r.platform_role==='owner'?'Owner':r.platform_role==='admin'?'Admin':'User','pd-tag');line.append(person,badge);list.append(line);
   if(r.platform_role==='owner')continue;const target=r.platform_role==='admin'?'user':'admin',label=target==='admin'?'Grant Admin':'Remove Admin',b=el('button',label,'btn');b.type='button';line.append(b);b.onclick=async()=>{if(!owns()||busy||!window.confirm(label+' for '+r.email+'?'))return;busy=true;b.disabled=true;status.textContent='Saving…';try{await write({account_id:r.id,role:target,expected_revision:r.revision,confirmed:true});if(!owns())return;status.textContent='Saved.';busy=false;await load(null)}catch{if(owns())status.textContent='Change not confirmed. Refresh and verify the current role.'}finally{busy=false;if(owns())b.disabled=false}};
  }}
  async function load(after=null){if(busy||!owns())return;busy=true;more.disabled=true;try{const data=await read(after);if(!owns())return;if(!Array.isArray(data?.accounts))throw Error();repaint(data.accounts,!!after);status.textContent=data.accounts.length?'':'No accounts to show.';more.hidden=typeof data.next!=='string'||!data.next;more.onclick=()=>load(data.next)}catch{if(owns()){status.textContent='Accounts unavailable.';more.textContent='Try again';more.hidden=false;more.onclick=()=>load(null)}}finally{busy=false;if(owns())more.disabled=false}}
  void load(null)
 }
 return {mount,clear}
}
