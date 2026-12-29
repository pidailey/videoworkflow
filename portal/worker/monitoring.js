// Workers deploy independently, without an npm bundle. Keep this module identical
// in both workers. Only allowlisted fields enter an envelope, never request data.
function sampleRate(value) {
  const n = Number(value ?? 0.01);
  return n >= 0 && n <= 1 ? n : 0.01;
}

function routeName(request) {
  const path = new URL(request.url).pathname;
  const group = /^\/(api|hooks|login|signup|assets|settings)(?:\/|$)/.exec(path)?.[1];
  const method = ['GET','POST','PUT','PATCH','DELETE'].includes(request.method) ? request.method : 'OTHER';
  return method + ' /' + (group || (path === '/' ? '' : 'other'));
}

const id = () => crypto.randomUUID().replaceAll('-', '');

async function send(match, name, start, status, sampled, failure) {
  const [, key, host, project] = match;
  const endpoint = 'https://' + host + '/api/' + project + '/envelope/?sentry_version=7&sentry_key=' + key;
  const trace = {trace_id:id(), span_id:id().slice(0,16), op:'http.server',
    status:status >= 500 ? 'internal_error' : 'ok'};
  const common = {timestamp:Date.now()/1000, platform:'javascript', transaction:name,
    contexts:{trace}, tags:{status:String(status)}};
  const event_id = id();
  const items = [JSON.stringify({event_id})];
  function add(type, fields) {
    items.push(JSON.stringify({type}), JSON.stringify({...common,...fields,event_id}));
  }
  if (status >= 500) {
    const location = failure instanceof Error
      ? failure.stack?.split('\n').slice(1).find(line => /index\.js:\d+:\d+/.test(line))?.match(/index\.js:\d+:\d+/)?.[0]
      : undefined;
    add('event', {level:'error',message:name + ' HTTP ' + status + (location ? ' at '+location : '')});
  }
  else if (sampled) add('transaction', {type:'transaction',start_timestamp:start,spans:[]});
  await fetch(endpoint, {method:'POST', redirect:'error', signal:AbortSignal.timeout(2000),
    headers:{'content-type':'application/x-sentry-envelope'},body:[...items,''].join('\n')});
}

export async function monitoredFetch(handler, request, env, ctx) {
  const match = /^https:\/\/([a-f0-9]{32})@(o\d+\.ingest\.(?:de|us)\.sentry\.io)\/(\d+)$/.exec(env?.SENTRY_DSN || '');
  if (!match || !ctx?.waitUntil) return handler(request, env, ctx);
  const start = Date.now()/1000;
  const sampled = Math.random() < sampleRate(env.SENTRY_TRACE_RATE);
  let status = 500, failure;
  try {
    const response = await handler(request,env,ctx);
    status = response.status;
    return response;
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    try {
      if (status >= 500 || sampled) {
        ctx.waitUntil(send(match,routeName(request),start,status,sampled,failure).catch(() => {}));
      }
    } catch { /* Never mask the original response or exception. */ }
  }
}
