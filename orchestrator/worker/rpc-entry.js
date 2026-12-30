// Future private-service deployment entry. Preserves the original Worker
// fetch handler exactly and adds only a named, gated journal RPC. Existing
// deployed orchestration main is not changed by this module.
import {WorkerEntrypoint} from 'cloudflare:workers';
import {resolveNativeMediaJournal} from './native-media-journal.js';
export {default} from './index.js';
export class NativeFinalMediaJournal extends WorkerEntrypoint{
 async resolveNativeMediaJournal(selection,session,scope){return resolveNativeMediaJournal(this.env,selection,session,scope)}
}
