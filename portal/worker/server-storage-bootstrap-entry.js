// Separate operator-only named RPC. Not reachable through the default fetch,
// scheduler, user authentication or the ordinary Drive provider entrypoint.
import {WorkerEntrypoint} from 'cloudflare:workers';
import {createHash,timingSafeEqual} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {bootstrapServerStorage,probeServerStorageIdentity} from './server-storage-bootstrap.js';
const nonce=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const maxWindow=900,epoch=()=>Math.floor(Date.now()/1000);
async function authorized(env,authorization,operation){
  if(env?.SERVER_DRIVE_IDENTITY_LINEAGE!==undefined||env?.SERVER_DRIVE_BOOTSTRAP_ENABLED!=='true'||!env.WORKFLOW_DB)return {status:'disabled'};
  const secret=env.SERVER_DRIVE_BOOTSTRAP_OPERATOR_TOKEN,expires=env.SERVER_DRIVE_BOOTSTRAP_EXPIRES_AT,t=epoch();
  if(!nonce(secret)||!nonce(authorization)||typeof expires!=='string'||!/^\d{10}$/.test(expires)||Number(expires)<=t||Number(expires)>t+maxWindow||!timingSafeEqual(Buffer.from(secret,'hex'),Buffer.from(authorization,'hex')))return {status:'denied'};
  // A token is for exactly one invocation (including a failed or ambiguous
  // provider operation). An authorized repair requires a new random token.
  // No credentials are stored; this bounded digest journal prevents replay.
  try{
   const digest=createHash('sha256').update('server-storage-bootstrap-operator-v1\0'+secret).digest('hex');
   const claimed=await env.WORKFLOW_DB.prepare("INSERT OR IGNORE INTO server_drive_bootstrap_operator(token_hash,expires_at,consumed_at) SELECT ?,?,? WHERE (SELECT COUNT(*) FROM server_drive_bootstrap_operator)<32").bind(digest,Number(expires),t).run();
   if(claimed?.meta?.changes!==1)return {status:'denied'};
   if(epoch()>=Number(expires))return {status:'denied'};
   return await operation(env);
  }catch{return {status:'pending'}}
}
export class ServerStorageBootstrap extends WorkerEntrypoint {
 async bootstrap(authorization){return authorized(this.env,authorization,bootstrapServerStorage)}
 async probeIdentity(authorization){return authorized(this.env,authorization,probeServerStorageIdentity)}
}
