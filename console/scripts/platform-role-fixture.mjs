// Synthetic, linked Portal account registry for Console authorization tests.
// A legacy Full or Read-only grant does not create a platform administrator.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
export function platformRoleFixture(env,consoleDb,accounts,{owner=null}={}){
 const portal=new DatabaseSync(':memory:'),dir=new URL('../../portal/migrations/',import.meta.url);
 for(const f of readdirSync(dir).filter(f=>f.endsWith('.sql')).sort())portal.exec(readFileSync(new URL(f,dir),'utf8'));
 const wrap=q=>{const bind=(...a)=>({first:async()=>q.get(...a),all:async()=>({results:q.all(...a)}),run:async()=>({meta:q.run(...a)})});return {bind,...bind()}};
 env.WORKFLOW_DB={prepare:s=>wrap(portal.prepare(s))};env.WORKFLOW_OWNER_EMAIL=owner?.email||'not-linked-owner@example.test';
 const map=new Map();
 for(const [i,p] of accounts.entries()){
  const k=consoleDb.prepare('SELECT folder_id FROM drive_access_keys WHERE profile=? AND email=?').get(p.id,p.email);
  const id=Buffer.alloc(16,i+10).toString('base64url'),ref=createHash('sha256').update(JSON.stringify(['workflow-run-creator-v1',k.folder_id,p.email])).digest('hex');
  portal.prepare("INSERT INTO portal_key_accounts(id,email,drive_profile,owner_ref,status,access,created,updated) VALUES(?,?,?,?,'approved','full',unixepoch(),unixepoch())").run(id,p.email,p.id,ref);map.set(p.id,{id,ref,folder:k.folder_id});
 }
 function admin(p){const {id,ref,folder}=map.get(p.id);consoleDb.prepare("INSERT INTO platform_admin_grants VALUES(?,?,?,?,?,1,1,1,unixepoch(),?) ON CONFLICT(account_id) DO UPDATE SET revision=revision+1,enabled=1").run(id,ref,p.id,p.email,folder,'a'.repeat(64))}
 return {portal,map,admin};
}
