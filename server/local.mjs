// A plain Node stand-in for the Cloudflare runtime, so the backend runs and is tested locally with no account and no
// npm install. It mirrors only what server/src/worker.js uses: a Durable Object namespace (idFromName, get, stub.fetch),
// per-object storage (get, put, delete, setAlarm), one request at a time per object, and alarms.
//
//   node server/local.mjs                       http://127.0.0.1:8787 (wrangler dev's default port)
//   node server/local.mjs --port 8790           another port
//   node server/local.mjs --turn-secret x --turn-urls turn:127.0.0.1:3478   try the coturn path (values never saved)
//
// CF-Connecting-IP: like Cloudflare, the stand-in sets it to the caller's own address and ignores one the caller sent.
// Tests that act as several addresses start it with startLocal({ trustClientIp: true }), which keeps the caller's header.
//
// Data lives in memory and is gone when the process stops. Bound to 127.0.0.1 only.
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import worker, { HeroSave, LobbyRoom, HeroAccount, CodeLimit } from './src/worker.js';

function namespace(Cls, env) {
  const objects = new Map();
  const make = (name) => {
    const data = new Map();
    let alarmAt = null, alarmTimer = null, chain = Promise.resolve();
    const storage = {
      async get(k) { return data.has(k) ? structuredClone(data.get(k)) : undefined; },
      async put(k, v) { data.set(k, structuredClone(v)); },
      async delete(k) { return data.delete(k); },
      async setAlarm(t) {
        alarmAt = Number(t);
        if (alarmTimer) clearTimeout(alarmTimer);
        // real time drives the timer; with a fake clock (env.clock, the tests) only runAlarms() fires them
        if (typeof env.clock === 'function') return;
        alarmTimer = setTimeout(() => { alarmTimer = null; run(() => obj.alarm && obj.alarm()); }, Math.max(0, Math.min(2 ** 31 - 1, alarmAt - Date.now())));
        alarmTimer.unref();
      },
      async getAlarm() { return alarmAt; },
      async deleteAlarm() { alarmAt = null; if (alarmTimer) clearTimeout(alarmTimer); alarmTimer = null; },
      _size: () => data.size,
    };
    const state = { id: { name, toString: () => name }, storage };
    const obj = new Cls(state, env);
    // a Durable Object handles one event at a time; this queue gives the stand-in the same ordering
    const run = (fn) => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };
    return { obj, storage, run, alarmDue: (now) => alarmAt != null && now >= alarmAt, clearAlarm: () => { alarmAt = null; } };
  };
  return {
    idFromName: (name) => ({ name: String(name), toString: () => String(name) }),
    get(id) {
      const name = String(id.name);
      if (!objects.has(name)) objects.set(name, make(name));
      const o = objects.get(name);
      return { fetch: (req) => o.run(() => o.obj.fetch(req)) };
    },
    /** stand-in only: fire every alarm that is due by `now` (the fake clock the tests use) */
    async runAlarms(now) {
      for (const o of objects.values()) if (o.alarmDue(now)) { o.clearAlarm(); await o.run(() => o.obj.alarm && o.obj.alarm()); }
    },
    /** stand-in only: how many keys an object holds (tests check that an alarm really cleared storage) */
    sizeOf: (name) => (objects.has(String(name)) ? objects.get(String(name)).storage._size() : 0),
  };
}

/** Start the stand-in. Returns { url, port, env, close() }. opts.env adds vars (TURN_SECRET, clock, ...). */
export async function startLocal({ port = 8787, env: extra = {}, trustClientIp = false } = {}) {
  const env = { ALLOWED_ORIGINS: '*', ...extra };
  env.SAVES = namespace(HeroSave, env);
  env.LOBBY = namespace(LobbyRoom, env);
  env.ACCOUNTS = namespace(HeroAccount, env);   // heroes lane: hero codes (server/src/accounts.js)
  env.CODE_LIMIT = namespace(CodeLimit, env);   // heroes2 lane: new codes an address may make in a day
  const srv = http.createServer(async (nreq, nres) => {
    try {
      const chunks = [];
      for await (const c of nreq) chunks.push(c);
      const body = chunks.length && !['GET', 'HEAD'].includes(nreq.method) ? Buffer.concat(chunks) : undefined;
      const headers = { ...nreq.headers };
      if (!trustClientIp || !headers['cf-connecting-ip']) headers['cf-connecting-ip'] = String(nreq.socket.remoteAddress || '');
      const req = new Request(`http://127.0.0.1${nreq.url}`, { method: nreq.method, headers, body });
      const res = await worker.fetch(req, env);
      nres.writeHead(res.status, Object.fromEntries(res.headers));
      nres.end(Buffer.from(await res.arrayBuffer()));
    } catch (e) {
      nres.writeHead(500, { 'Content-Type': 'application/json' });
      nres.end(JSON.stringify({ ok: false, why: 'stand_in_error' }));
    }
  });
  srv.keepAliveTimeout = 1000;
  await new Promise((ok, no) => { srv.once('error', no); srv.listen(port, '127.0.0.1', ok); });
  const p = srv.address().port;
  return {
    url: `http://127.0.0.1:${p}`, port: p, env,
    close: () => new Promise((ok) => { srv.closeAllConnections && srv.closeAllConnections(); srv.close(() => ok()); }),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
  const env = {};
  if (arg('--turn-secret')) env.TURN_SECRET = arg('--turn-secret');
  if (arg('--turn-urls')) env.TURN_URLS = arg('--turn-urls');
  const s = await startLocal({ port: Number(arg('--port') || 8787), env });
  console.log(`Lexicon Realms backend (local stand-in) on ${s.url}  relay: ${env.TURN_SECRET ? 'coturn' : 'none (STUN only)'}`);
}
