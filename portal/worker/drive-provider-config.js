// Drive and Gmail may belong to distinct provider projects/user scopes.
// This helper stays server-side and never exposes the selected credentials.
const hasDedicated=e=>e?.WORKFLOW_DRIVE_COMPOSIO_API_KEY!==undefined||e?.WORKFLOW_DRIVE_COMPOSIO_USER_ID!==undefined||e?.WORKFLOW_DRIVE_COMPOSIO_AUTH_CONFIG_ID!==undefined;
export function driveProviderCredentials(env){
 const dedicated=hasDedicated(env);
 const key=dedicated?env?.WORKFLOW_DRIVE_COMPOSIO_API_KEY:env?.WORKFLOW_COMPOSIO_API_KEY;
 const user=dedicated?env?.WORKFLOW_DRIVE_COMPOSIO_USER_ID:env?.WORKFLOW_COMPOSIO_USER_ID;
 const config=dedicated?env?.WORKFLOW_DRIVE_COMPOSIO_AUTH_CONFIG_ID:null;
 if(typeof key!=='string'||key.length<=16||typeof user!=='string'||!user.trim()||dedicated&&(typeof config!=='string'||!/^ac_[A-Za-z0-9_-]{1,180}$/.test(config)))return null;
 return {key,user,dedicated,config};
}
// The existing pair is allowed if neither dedicated setting is supplied;
// partial or invalid dedicated settings never fall back to Gmail credentials.
export const dedicatedDriveConfigurationValid=env=>!hasDedicated(env)||driveProviderCredentials(env)!==null;
