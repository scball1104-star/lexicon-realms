// The game's side of the small backend (server/README.md). Loaded ONLY with ?cloud=1 (coop.js imports it on demand),
// so without the flag the game behaves exactly as before: STUN only, room codes over the free MQTT brokers, saves on
// this device only.
//
//   const c = startCloud({ q, iceServers })   fetches ICE servers into that array (TURN once Scott's relay exists)
//   c.ice                                     Promise<{ iceServers, relay, why }>   never rejects
//   c.lobbyHost(code, info)                   registers a game code, refreshes it while info() returns an object
//   c.lobbyLookup(code)                       { ok, name, version, players } | { ok: false, why }
//   c.pushHero(charId, hero) / c.pullHero(heroKey) / c.heroKeyOf(charId)   cloud saves signed with this hero's key
//
// Nothing here throws into the game: every call has a time limit and a backend that is down or missing reads as
// { ok: false, why: 'unreachable' | 'timeout' | ... } and the ICE list stays the STUN one the game already uses.
import { ICE_DEFAULT } from './transport.js';

/** Where the backend lives. Until Scott deploys it, the local stand-in (server/local.mjs, wrangler dev's port). */
export const CLOUD_DEFAULT = 'http://127.0.0.1:8787';
export const CLOUD_MS = 4000;
export const LOBBY_BEAT_MS = 60000;      // refresh well inside the server's 120 s entry life
const KEYS = 'lr_cloud_keys_v1';
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' };

export const cloudOn = (q) => !!q && q.get('cloud') === '1';
/** ?cloudurl= may point only at this machine (a dev backend); anything else uses the built-in address. */
export function cloudBase(q) {
  const v = q && q.get('cloudurl');
  if (v) {
    try {
      const u = new URL(v);
      if (/^https?:$/.test(u.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) return u.origin;
    } catch { /* not a URL */ }
  }
  return CLOUD_DEFAULT;
}

// ---------------------------------------------------------------- helpers (server/src/worker.js has the same ones)
export const b64u = (bytes) => {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const sha256 = async (data) => new Uint8Array(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? new TextEncoder().encode(data) : data));
export const saveMessage = (heroKey, rev, blobHash) => `lr-save-v1|${heroKey}|${rev}|${blobHash}`;

/** One request with a time limit. Never throws: { ok, status, data, why }. */
export async function call(base, path, { method = 'GET', body, headers = {}, timeoutMs = CLOUD_MS, fetchFn = globalThis.fetch } = {}) {
  if (typeof fetchFn !== 'function') return { ok: false, status: 0, why: 'no_fetch' };
  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer = null;
  const late = new Promise((res) => { timer = setTimeout(() => { if (ac) ac.abort(); res({ ok: false, status: 0, why: 'timeout' }); }, timeoutMs); });
  const go = (async () => {
    try {
      const r = await fetchFn(base + path, { method, headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body), signal: ac ? ac.signal : undefined });
      let data = null;
      try { data = await r.json(); } catch { data = null; }
      if (!r.ok) return { ok: false, status: r.status, data, why: (data && data.why) || `http_${r.status}` };
      return { ok: true, status: r.status, data };
    } catch (e) {
      return { ok: false, status: 0, why: e && e.name === 'AbortError' ? 'timeout' : 'unreachable' };
    }
  })();
  try { return await Promise.race([go, late]); } finally { clearTimeout(timer); }
}

// ---------------------------------------------------------------- ICE
const goodIce = (s) => s && (typeof s.urls === 'string' || (Array.isArray(s.urls) && s.urls.every((u) => typeof u === 'string')))
  && [].concat(s.urls).every((u) => /^(stun|turn|turns):/.test(u));

/** The ICE servers to use. Any failure (down, slow, odd answer) returns today's STUN list, relay false. */
export async function getIce({ base = CLOUD_DEFAULT, timeoutMs = CLOUD_MS, fetchFn } = {}) {
  const r = await call(base, '/ice', { timeoutMs, fetchFn });
  const list = r.ok && r.data && Array.isArray(r.data.iceServers) ? r.data.iceServers.filter(goodIce) : [];
  if (!list.length) return { iceServers: ICE_DEFAULT.map((s) => ({ ...s })), relay: false, why: r.ok ? 'bad_answer' : r.why };
  return { iceServers: list, relay: !!r.data.relay, why: null };
}

// ---------------------------------------------------------------- hero keys (one ECDSA P-256 pair per hero, on this device)
function memStore() { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; }
function defaultStore() { try { if (typeof localStorage !== 'undefined') return localStorage; } catch { /* blocked */ } return memStore(); }

export function createKeyring(storage = defaultStore()) {
  const read = () => { try { return JSON.parse(storage.getItem(KEYS) || '{}') || {}; } catch { return {}; } };
  const write = (all) => { try { storage.setItem(KEYS, JSON.stringify(all)); } catch { /* full or blocked: the key lives this session only */ } };
  const cache = new Map();
  async function keyFor(charId) {
    const id = String(charId);
    if (cache.has(id)) return cache.get(id);
    const all = read();
    let rec = all[id];
    if (!rec || !rec.priv || !rec.pub) {
      const kp = await crypto.subtle.generateKey(ECDSA, true, ['sign', 'verify']);
      const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
      rec = { pub: b64u(pubRaw), heroKey: b64u(await sha256(pubRaw)), priv: await crypto.subtle.exportKey('jwk', kp.privateKey), rev: 0 };
      all[id] = rec; write(all);
    }
    const priv = await crypto.subtle.importKey('jwk', rec.priv, ECDSA, false, ['sign']);
    const k = { heroKey: rec.heroKey, pub: rec.pub, priv,
      get rev() { return read()[id]?.rev || 0; },
      setRev(n) { const a = read(); if (a[id]) { a[id].rev = n; write(a); } } };
    cache.set(id, k);
    return k;
  }
  return { keyFor };
}

export async function signSave(k, rev, blob) {
  const msg = new TextEncoder().encode(saveMessage(k.heroKey, rev, b64u(await sha256(blob))));
  return b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k.priv, msg));
}

// ---------------------------------------------------------------- the client
export function createCloud({ base = CLOUD_DEFAULT, fetchFn, storage, timeoutMs = CLOUD_MS } = {}) {
  const keys = createKeyring(storage || defaultStore());
  const opt = (o = {}) => ({ fetchFn, timeoutMs, ...o });

  async function pushHero(charId, hero) {
    const k = await keys.keyFor(charId);
    const blob = typeof hero === 'string' ? hero : JSON.stringify(hero);
    const put = async (rev) => call(base, `/save/${k.heroKey}`, opt({ method: 'PUT', body: { pub: k.pub, rev, blob, sig: await signSave(k, rev, blob) } }));
    let rev = k.rev + 1;
    let r = await put(rev);
    // this device was behind (a restored key, a lost write): step past the server's revision once
    if (!r.ok && r.why === 'stale_rev' && r.data && Number.isSafeInteger(r.data.rev)) { rev = r.data.rev + 1; r = await put(rev); }
    if (r.ok) k.setRev(rev);
    return r.ok ? { ok: true, rev, heroKey: k.heroKey } : { ok: false, why: r.why };
  }
  async function pullHero(heroKey) {
    const r = await call(base, `/save/${heroKey}`, opt());
    if (!r.ok) return { ok: false, why: r.why };
    try { return { ok: true, rev: r.data.rev, hero: JSON.parse(r.data.blob), at: r.data.at }; } catch { return { ok: false, why: 'bad_blob' }; }
  }
  const heroKeyOf = async (charId) => (await keys.keyFor(charId)).heroKey;

  const tokens = new Map();   // code -> the token that proves this tab registered it
  async function lobbyRegister(code, info = {}) {
    const tok = tokens.get(code);
    const r = await call(base, `/lobby/${code}`, opt({ method: 'POST', body: info, headers: tok ? { 'X-Lobby-Token': tok } : {} }));
    if (r.ok && r.data.token) tokens.set(code, r.data.token);
    return r.ok ? { ok: true, expiresAt: r.data.expiresAt } : { ok: false, why: r.why };
  }
  async function lobbyRemove(code) {
    const tok = tokens.get(code);
    if (!tok) return { ok: true };
    const r = await call(base, `/lobby/${code}`, opt({ method: 'DELETE', headers: { 'X-Lobby-Token': tok } }));
    tokens.delete(code);
    return r.ok ? { ok: true } : { ok: false, why: r.why };
  }
  async function lobbyLookup(code) {
    const r = await call(base, `/lobby/${String(code).toUpperCase()}`, opt());
    if (!r.ok) return { ok: false, why: r.why === 'no_game' ? 'no_room' : r.why };
    return { ok: true, name: r.data.name, version: r.data.version, players: r.data.players, expiresAt: r.data.expiresAt };
  }
  /** Register and keep a code alive while info() returns an object; the first null takes it down. Returns stop(). */
  function lobbyHost(code, info, beatMs = LOBBY_BEAT_MS) {
    let timer = null, stopped = false;
    const stop = () => { if (stopped) return; stopped = true; clearInterval(timer); lobbyRemove(code); };
    const beat = () => { if (stopped) return; const i = info(); if (!i) { stop(); return; } lobbyRegister(code, i); };
    beat();
    timer = setInterval(beat, beatMs);
    return stop;
  }
  return { base, pushHero, pullHero, heroKeyOf, lobbyRegister, lobbyRemove, lobbyLookup, lobbyHost, ice: (o) => getIce({ base, fetchFn, timeoutMs, ...o }) };
}

/**
 * coop.js's one entry point. Fills `iceServers` in place (the array every flow already holds) from the backend;
 * an empty array (?stun=0, the tests' no-STUN mode) is left alone. A backend that is down changes nothing.
 */
export function startCloud({ q, iceServers = null, fetchFn, storage } = {}) {
  const c = createCloud({ base: cloudBase(q), fetchFn, storage });
  c.ice = getIce({ base: c.base, fetchFn }).then((r) => {
    if (iceServers && iceServers.length && r.relay) iceServers.splice(0, iceServers.length, ...r.iceServers);
    return r;
  });
  return c;
}
