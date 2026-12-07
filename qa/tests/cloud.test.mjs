// Backend lane (server/README.md): cloud saves signed to a hero key, the lobby and its expiry, the ICE hook, and the
// client falling back cleanly when the backend is down. Runs the Worker in the plain Node stand-in (server/local.mjs).
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createHmac } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { startLocal } from '../../server/local.mjs';
import worker, { saveMessage as serverMessage, iceServers as serverIce, coturnCredential, b64u, MAX_BLOB } from '../../server/src/worker.js';
import { createCloud, startCloud, getIce, call, cloudBase, cloudOn, saveMessage as clientMessage, createKeyring, signSave, CLOUD_DEFAULT } from '../../src/net/cloud.js';
import { ICE_DEFAULT } from '../../src/net/transport.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
async function withServer(env, fn) {
  const s = await startLocal({ port: 0, env });
  try { return await fn(s); } finally { await s.close(); }
}
const put = (s, key, body) => fetch(`${s.url}/save/${key}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, data: await r.json() }));
/** a port nothing listens on */
async function deadPort() {
  const srv = net.createServer();
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const p = srv.address().port;
  await new Promise((ok) => srv.close(ok));
  return p;
}

export const tests = [
  {
    name: 'cloud save round trip: push, pull, push again, a second device pulls by hero key',
    async fn() {
      await withServer({}, async (s) => {
        const c = createCloud({ base: s.url, storage: mem() });
        const hero = { name: 'Wren', cls: 'warden', look: 3, state: { level: 12, gold: 40 } };
        const a = await c.pushHero('char1', hero);
        assert(a.ok, `push failed: ${a.why}`);
        eq(a.rev, 1, 'first rev');
        eq(a.heroKey.length, 43, 'hero key length');
        const b = await c.pullHero(a.heroKey);
        assert(b.ok, `pull failed: ${b.why}`);
        eq(JSON.stringify(b.hero), JSON.stringify(hero), 'same hero back');
        hero.state.level = 13;
        const a2 = await c.pushHero('char1', hero);
        assert(a2.ok && a2.rev === 2, `second push rev ${a2.rev} ${a2.why}`);
        const other = createCloud({ base: s.url, storage: mem() });
        const b2 = await other.pullHero(a.heroKey);
        eq(b2.hero.state.level, 13, 'another device reads the newest save');
        eq((await other.pullHero('A'.repeat(43))).why, 'no_save', 'an unknown hero key');
        // a key ring kept in storage survives a new client on the same device (same hero key, rev carried on)
        const st = mem();
        const c1 = createCloud({ base: s.url, storage: st });
        const k1 = (await c1.pushHero('x', { n: 1 })).heroKey;
        const r2 = await createCloud({ base: s.url, storage: st }).pushHero('x', { n: 2 });
        eq(r2.heroKey, k1, 'same hero key after reload');
        eq(r2.rev, 2, 'rev carried on');
      });
    },
  },
  {
    name: 'cloud save signatures: a bad signature, another key, a key you do not hold, a replay all rejected',
    async fn() {
      await withServer({}, async (s) => {
        const ringA = createKeyring(mem()), ringB = createKeyring(mem());
        const A = await ringA.keyFor('a'), B = await ringB.keyFor('b');
        const blob = JSON.stringify({ name: 'Ash' });
        // claiming A's key with B's public key (the key hashes to A, the pub is B's)
        let r = await put(s, A.heroKey, { pub: B.pub, rev: 1, blob, sig: await signSave(B, 1, blob) });
        eq(r.status, 403, 'claim with the wrong pub'); eq(r.data.why, 'key_mismatch', 'why');
        // A's own first write
        r = await put(s, A.heroKey, { pub: A.pub, rev: 1, blob, sig: await signSave(A, 1, blob) });
        eq(r.status, 200, `first write ${JSON.stringify(r.data)}`);
        // B signs a write to A's key (B's signature over A's message)
        const evil = JSON.stringify({ name: 'Ash', gold: 999999 });
        r = await put(s, A.heroKey, { rev: 2, blob: evil, sig: await signSave({ ...B, heroKey: A.heroKey }, 2, evil) });
        eq(r.status, 403, 'another key'); eq(r.data.why, 'bad_sig', 'why');
        // A's valid signature, but the blob was changed after signing
        const sig2 = await signSave(A, 2, blob);
        r = await put(s, A.heroKey, { rev: 2, blob: evil, sig: sig2 });
        eq(r.status, 403, 'tampered blob');
        // A's signature, rev changed after signing
        r = await put(s, A.heroKey, { rev: 3, blob, sig: sig2 });
        eq(r.status, 403, 'tampered rev');
        // garbage signature
        r = await put(s, A.heroKey, { rev: 2, blob, sig: 'AAAA' });
        eq(r.status, 403, 'garbage sig');
        // replaying the rev 1 write (valid signature, old rev)
        r = await put(s, A.heroKey, { rev: 1, blob, sig: await signSave(A, 1, blob) });
        eq(r.status, 409, 'replay'); eq(r.data.why, 'stale_rev', 'why');
        // the save is still A's original
        const g = await (await fetch(`${s.url}/save/${A.heroKey}`)).json();
        eq(g.blob, blob, 'nothing overwrote it'); eq(g.rev, 1, 'rev');
        // a bad hero key path, an oversize blob
        eq((await put(s, 'short', { rev: 1, blob, sig: 'x' })).status, 400, 'bad key path');
        const big = 'x'.repeat(MAX_BLOB + 1);
        eq((await put(s, A.heroKey, { rev: 2, blob: big, sig: await signSave(A, 2, big) })).status, 413, 'too big');
      });
    },
  },
  {
    name: 'the client and the server sign the very same message',
    fn() {
      eq(clientMessage('k', 7, 'h'), serverMessage('k', 7, 'h'), 'saveMessage');
      eq(clientMessage('k', 7, 'h'), 'lr-save-v1|k|7|h', 'format');
    },
  },
  {
    name: 'lobby: register, look up, a taken code, refresh, expiry, the alarm clears storage, remove',
    async fn() {
      let now = 1_000_000;
      await withServer({ clock: () => now }, async (s) => {
        const host = createCloud({ base: s.url, storage: mem() });
        const friend = createCloud({ base: s.url, storage: mem() });
        const r = await host.lobbyRegister('ABCDE', { name: 'Wren', version: 'v1', players: 1, ttl: 60 });
        assert(r.ok, `register ${r.why}`);
        eq(r.expiresAt, now + 60000, 'expiry');
        let f = await friend.lobbyLookup('abcde');
        assert(f.ok, `lookup ${f.why}`); eq(f.name, 'Wren', 'name'); eq(f.version, 'v1', 'version');
        // someone else cannot take a live code
        eq((await friend.lobbyRegister('ABCDE', { name: 'Thief' })).why, 'taken', 'taken');
        eq((await friend.lobbyRemove('ABCDE')).ok, true, 'a remove without a token is a no-op on the client');
        const del = await fetch(`${s.url}/lobby/ABCDE`, { method: 'DELETE', headers: { 'X-Lobby-Token': 'wrong' } });
        eq(del.status, 403, 'remove with a wrong token');
        // the host refreshes at 50 s; it lives to 110 s
        now += 50000;
        assert((await host.lobbyRegister('ABCDE', { name: 'Wren', version: 'v1', ttl: 60 })).ok, 'refresh');
        now += 59000;
        assert((await friend.lobbyLookup('ABCDE')).ok, 'still live before expiry');
        now += 2000;
        f = await friend.lobbyLookup('ABCDE');
        eq(f.ok, false, 'expired'); eq(f.why, 'no_room', 'expired why');
        // once expired, anyone may register the code
        const g = await friend.lobbyRegister('ABCDE', { name: 'Next', ttl: 30 });
        assert(g.ok, 'a new host after expiry');
        // the alarm alone (no read) clears an expired entry from storage
        await host.lobbyRegister('FGHJK', { name: 'Quiet', ttl: 20 });
        eq(s.env.LOBBY.sizeOf('FGHJK'), 1, 'stored');
        now += 21000;
        await s.env.LOBBY.runAlarms(now);
        eq(s.env.LOBBY.sizeOf('FGHJK'), 0, 'alarm cleared it');
        // remove by its host
        await host.lobbyRegister('MNPQR', { name: 'Wren' });
        assert((await host.lobbyRemove('MNPQR')).ok, 'remove');
        eq((await friend.lobbyLookup('MNPQR')).ok, false, 'gone after remove');
        // a code outside the room-code alphabet
        eq((await friend.lobbyLookup('AB0O1')).why, 'bad_code', 'bad code');
        // ttl is clamped to the server ceiling
        const big = await host.lobbyRegister('STUVW', { name: 'Wren', ttl: 99999 });
        eq(big.expiresAt, now + 600000, 'ttl clamp');
      });
    },
  },
  {
    // Fake clock: lobbyHost takes no clock, so this test swaps the global setInterval/clearInterval only while it runs,
    // captures the heartbeat's own timer, and fires its beats by hand. No real 30 ms window, so a busy PC cannot make
    // it miss a beat, and no real timer is ever left running when it fails (that leftover once crashed lazy3d).
    name: 'lobby heartbeat: lobbyHost keeps refreshing, and takes the code down once info() says the room closed',
    async fn() {
      await withServer({}, async (s) => {
        const pending = new Set(), sent = [];
        const fetchFn = (url, init) => {   // every request the client makes, tracked so none outlives the server
          sent.push(`${init.method || 'GET'} ${new URL(url).pathname}`);
          const p = fetch(url, init); pending.add(p); p.finally(() => pending.delete(p)).catch(() => {}); return p;
        };
        const posts = () => sent.filter((x) => x === 'POST /lobby/WXYZ2').length;
        const settle = async () => { while (pending.size) await Promise.allSettled([...pending]); };
        const host = createCloud({ base: s.url, storage: mem(), fetchFn });
        const realSet = globalThis.setInterval, realClear = globalThis.clearInterval;
        const hb = { fn: null, ms: null, handle: { unref() { return this; }, ref() { return this; } }, cleared: 0, extra: 0 };
        let capture = true;
        globalThis.setInterval = (fn, ms, ...a) => {
          if (!capture) return realSet(fn, ms, ...a);
          hb.extra += hb.fn ? 1 : 0; hb.fn = fn; hb.ms = ms; return hb.handle;
        };
        globalThis.clearInterval = (h) => { if (h === hb.handle) hb.cleared++; else realClear(h); };
        let live = true, beats = 0, stop = null;
        try {
          stop = host.lobbyHost('WXYZ2', () => { beats++; return live ? { name: 'Wren' } : null; }, 30);
          capture = false;
          eq(hb.ms, 30, 'one repeating timer at the beat period');
          eq(hb.extra, 0, 'only one timer');
          eq(beats, 1, 'first beat at once'); await settle(); eq(posts(), 1, 'first register sent');
          assert((await host.lobbyLookup('WXYZ2')).ok, 'registered');
          hb.fn(); await settle(); hb.fn(); await settle();
          eq(beats, 3, 'a beat per tick'); eq(posts(), 3, 'a register per tick');
          assert((await host.lobbyLookup('WXYZ2')).ok, 'still registered');
          live = false;
          hb.fn(); await settle();
          eq(hb.cleared, 1, 'timer cleared once info() is null');
          eq(posts(), 3, 'no register once closed');
          eq(sent.filter((x) => x === 'DELETE /lobby/WXYZ2').length, 1, 'one remove sent');
          eq((await host.lobbyLookup('WXYZ2')).ok, false, 'taken down');
          const b = beats; hb.fn(); await settle();
          eq(beats, b, 'a stray tick after stop does nothing'); eq(posts(), 3, 'and sends nothing');
          stop(); await settle();
          eq(hb.cleared, 1, 'stop() after the room closed is a no-op');
        } finally {
          if (stop) stop();   // a failed check above still stops the heartbeat (its timer is the fake one)
          globalThis.setInterval = realSet; globalThis.clearInterval = realClear;
          await settle();   // nothing in flight when the server closes
        }
      });
    },
  },
  {
    name: 'ICE: STUN only with no relay set up; coturn credentials are the TURN REST ones; Cloudflare TURN through a stub',
    async fn() {
      await withServer({}, async (s) => {
        const r = await getIce({ base: s.url });
        eq(r.relay, false, 'no relay today');
        assert(r.iceServers.every((x) => String(x.urls).startsWith('stun:')), 'STUN only');
      });
      const secret = `test-${Math.random()}`;   // made up here, never saved
      await withServer({ TURN_SECRET: secret, TURN_URLS: 'turn:127.0.0.1:3478?transport=udp,turns:127.0.0.1:5349', clock: () => 1_700_000_000_000 }, async (s) => {
        const r = await getIce({ base: s.url });
        eq(r.relay, true, 'coturn relay');
        const t = r.iceServers.find((x) => [].concat(x.urls).some((u) => u.startsWith('turn')));
        eq(t.username, `${1_700_000_000 + 4 * 3600}:realms`, 'username = expiry:name');
        eq(t.credential, createHmac('sha1', secret).update(t.username).digest('base64'), 'HMAC-SHA1 credential');
        eq(t.urls.length, 2, 'both urls');
      });
      const fake = async (url, init) => {
        assert(url.includes('/v1/turn/keys/KID/credentials/generate'), url);
        eq(init.headers.Authorization, 'Bearer TOK', 'bearer');
        return new Response(JSON.stringify({ iceServers: { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'c' } }), { status: 201 });
      };
      const d = await (await serverIce({ CF_TURN_KEY_ID: 'KID', CF_TURN_KEY_TOKEN: 'TOK' }, fake)).json();
      eq(d.relay, true, 'cloudflare relay'); eq(d.via, 'cloudflare', 'via');
      const down = await (await serverIce({ CF_TURN_KEY_ID: 'KID', CF_TURN_KEY_TOKEN: 'TOK' }, async () => { throw new Error('offline'); })).json();
      eq(down.relay, false, 'Cloudflare down: STUN only'); eq(down.why, 'turn_unavailable', 'why');
      eq((await coturnCredential('s', 10, 'n')).credential, createHmac('sha1', 's').update('10:n').digest('base64'), 'coturn helper');
    },
  },
  {
    name: 'fallback: a backend that is down or hangs leaves today\'s STUN-only path, and nothing throws',
    async fn() {
      const dead = `http://127.0.0.1:${await deadPort()}`;
      let r = await getIce({ base: dead, timeoutMs: 1500 });
      eq(r.relay, false, 'no relay'); eq(r.why, 'unreachable', 'why');
      eq(JSON.stringify(r.iceServers), JSON.stringify(ICE_DEFAULT), 'the STUN list the game uses today');
      const c = createCloud({ base: dead, storage: mem(), timeoutMs: 1500 });
      eq((await c.pushHero('a', { n: 1 })).ok, false, 'push fails soft');
      eq((await c.pullHero('A'.repeat(43))).ok, false, 'pull fails soft');
      eq((await c.lobbyLookup('ABCDE')).why, 'unreachable', 'lookup fails soft');
      eq((await c.lobbyRegister('ABCDE', {})).ok, false, 'register fails soft');
      // a server that accepts the connection and never answers: the time limit wins
      const sockets = [];
      const hang = net.createServer((sock) => sockets.push(sock));
      await new Promise((ok) => hang.listen(0, '127.0.0.1', ok));
      try {
        const t0 = Date.now();
        r = await getIce({ base: `http://127.0.0.1:${hang.address().port}`, timeoutMs: 300 });
        eq(r.why, 'timeout', 'hung backend'); assert(Date.now() - t0 < 2000, `took ${Date.now() - t0} ms`);
        eq(r.iceServers[0].urls, ICE_DEFAULT[0].urls, 'STUN after a timeout');
      } finally { sockets.forEach((x) => x.destroy()); await new Promise((ok) => hang.close(ok)); }
      // a backend that answers nonsense
      r = await getIce({ base: 'http://x', fetchFn: async () => new Response('{"iceServers":[{"urls":"http://evil"}]}') });
      eq(r.why, 'bad_answer', 'odd answer'); eq(r.relay, false, 'no relay');
      // no fetch at all (a very old browser)
      eq((await call('http://x', '/ice', { fetchFn: null })).why, 'no_fetch', 'no fetch');
      // startCloud with the backend down: the array coop.js holds is untouched
      const ice = ICE_DEFAULT.map((x) => ({ ...x }));
      const sc = startCloud({ q: new URLSearchParams(`cloud=1&cloudurl=${encodeURIComponent(dead)}`), iceServers: ice, storage: mem() });
      await sc.ice;
      eq(JSON.stringify(ice), JSON.stringify(ICE_DEFAULT), 'iceServers unchanged');
    },
  },
  {
    name: 'startCloud puts a relay into the array coop.js holds; ?stun=0 (an empty list) stays empty',
    async fn() {
      const secret = `test-${Math.random()}`;
      await withServer({ TURN_SECRET: secret, TURN_URLS: 'turn:127.0.0.1:3478' }, async (s) => {
        const q = new URLSearchParams(`cloud=1&cloudurl=${encodeURIComponent(s.url)}`);
        const ice = ICE_DEFAULT.map((x) => ({ ...x }));
        await startCloud({ q, iceServers: ice, storage: mem() }).ice;
        assert(ice.some((x) => [].concat(x.urls).some((u) => u.startsWith('turn:'))), 'TURN added in place');
        const none = [];
        await startCloud({ q, iceServers: none, storage: mem() }).ice;
        eq(none.length, 0, '?stun=0 left alone');
      });
    },
  },
  {
    name: 'the flag: cloud.js loads only with the cloud on (live site, or ?cloud=1); ?cloudurl may point only at this machine',
    fn() {
      eq(cloudOn(new URLSearchParams(''), 'http://127.0.0.1:8834'), false, 'off by default on a dev server');
      eq(cloudOn(new URLSearchParams('')), false, 'off in Node (no page)');
      eq(cloudOn(new URLSearchParams('cloud=1')), true, 'on');
      eq(cloudBase(new URLSearchParams('cloudurl=https://evil.example')), CLOUD_DEFAULT, 'a remote override is ignored');
      eq(cloudBase(new URLSearchParams('cloudurl=http://localhost:9999/x')), 'http://localhost:9999', 'a local one is used');
      const src = fs.readFileSync(path.join(ROOT, 'src/net/coop.js'), 'utf8');
      assert(!/^import[^\n]*cloud\.js/m.test(src), 'coop.js has no static import of cloud.js');
      const line = src.split('\n').find((l) => l.includes("import('./cloud.js')"));
      assert(line && line.includes('cloudWanted(q)'), 'the dynamic import sits behind the flag');
      for (const f of fs.readdirSync(path.join(ROOT, 'src'), { recursive: true }).filter((x) => String(x).endsWith('.js') && !String(x).startsWith('vendor'))) {
        const s = fs.readFileSync(path.join(ROOT, 'src', String(f)), 'utf8');
        if (String(f).replace(/\\/g, '/') !== 'net/coop.js' && String(f).replace(/\\/g, '/') !== 'net/cloud.js') assert(!s.includes('cloud.js'), `${f} names cloud.js`);
      }
    },
  },
  {
    name: 'the Worker: health, CORS preflight, unknown routes; no secrets or account id in server/; no em dashes in its docs',
    async fn() {
      const h = await worker.fetch(new Request('http://x/health'), {});
      eq((await h.json()).ok, true, 'health');
      const o = await worker.fetch(new Request('http://x/save/abc', { method: 'OPTIONS', headers: { Origin: 'https://a.example' } }), { ALLOWED_ORIGINS: 'https://a.example' });
      eq(o.status, 204, 'preflight'); eq(o.headers.get('Access-Control-Allow-Origin'), 'https://a.example', 'origin echoed');
      eq((await worker.fetch(new Request('http://x/nope'), {})).status, 404, 'unknown route');
      eq((await worker.fetch(new Request('http://x/save/' + 'A'.repeat(43)), {})).status, 503, 'no binding answers 503, not a crash');
      const dir = path.join(ROOT, 'server');
      for (const f of fs.readdirSync(dir, { recursive: true }).map(String)) {
        const p = path.join(dir, f);
        if (fs.statSync(p).isDirectory()) continue;
        const s = fs.readFileSync(p, 'utf8');
        assert(!s.includes('—'), `${f} has an em dash`);
        assert(!/^\s*account_id\s*=/m.test(s), `${f} sets an account id`);
        assert(!/(TURN_SECRET|CF_TURN_KEY_TOKEN)\s*=\s*["'][^"'<]/.test(s), `${f} holds a secret value`);
      }
      assert(!fs.readFileSync(path.join(ROOT, 'src/net/cloud.js'), 'utf8').includes('—'), 'cloud.js em dash');
      eq(b64u(new Uint8Array([251, 255])), '-_8', 'base64url');
    },
  },
];
