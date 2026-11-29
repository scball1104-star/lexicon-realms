// The game's side of the small backend (server/README.md). coop.js imports it on demand while the cloud is on
// (cloudOn: on by default on the live site, CLOUD_SITE; ?cloud=0 turns it off, ?cloud=1 turns it on anywhere). With it
// off the game behaves exactly as before: STUN only, room codes over the free MQTT brokers, saves on this device only.
// A dev server or a test page is off unless it asks (?cloud=1), so tests and local play never touch the live Worker.
//
//   const c = startCloud({ q, iceServers })   fetches ICE servers into that array (TURN once Scott's relay exists)
//   c.ice                                     Promise<{ iceServers, relay, why }>   never rejects
//   c.lobbyHost(code, info)                   registers a game code, refreshes it while info() returns an object
//   c.lobbyLookup(code)                       { ok, name, version, players } | { ok: false, why }
//   c.pushHero(charId, hero) / c.pullHero(heroKey) / c.heroKeyOf(charId)   cloud saves signed with this hero's key
//   c.keys.exportRec(charId) / c.keys.importRec(charId, rec)            a hero's key for its backup code (src/ui/backup.js)
//   createSaveSync({ cloud, storage })                                  the save path: at most one push a minute per hero
//
// Nothing here throws into the game: every call has a time limit and a backend that is down or missing reads as
// { ok: false, why: 'unreachable' | 'timeout' | ... } and the ICE list stays the STUN one the game already uses.
import { ICE_DEFAULT } from './transport.js';

/** Where the backend lives: the Worker Scott deployed on 2026-11-28 (server/README.md). ?cloudurl= picks a local one. */
export const CLOUD_DEFAULT = 'https://lexicon-realms-backend.lexiconrealms.workers.dev';
/** The local stand-in (server/local.mjs, wrangler dev's port), for `?cloudurl=http://127.0.0.1:8787`. */
export const CLOUD_LOCAL = 'http://127.0.0.1:8787';
/** On by default since the cloud_live soak (2026-11-28), on the live site only: ?cloud=0 turns it off there. */
export const CLOUD_ON_BY_DEFAULT = true;
/** The live game's origin (the Worker's ALLOWED_ORIGINS has it). coop.js holds the same text (a test keeps them equal). */
export const CLOUD_SITE = 'https://scball1104-star.github.io';
export const CLOUD_MS = 4000;
export const LOBBY_BEAT_MS = 60000;      // refresh well inside the server's 120 s entry life
export const PULL_MS = 12000;            // a restore's look for a newer cloud save (the player waits on it)
const KEYS = 'lr_cloud_keys_v1';
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' };

export const SAVE_GAP_MS = 60000;        // a hero's cloud save at most once a minute (and at logout or a zone change)
const STATUS = 'lr_cloud_status_v1';

/** Is the cloud on for this page: ?cloud=1 on, ?cloud=0 off, otherwise the default on the live site (origin). */
export const cloudOn = (q, origin = typeof location !== 'undefined' ? location.origin : '') => {
  const v = q ? q.get('cloud') : null;
  return v === '1' ? true : v === '0' ? false : CLOUD_ON_BY_DEFAULT && origin === CLOUD_SITE;
};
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

/** One request with a time limit. Never throws: { ok, status, data, why }. Asks for soft answers (?soft=1: an expected
 *  "no" comes as 200 { ok: false }, so the browser logs no failed load); an older Worker ignores it and sends the 4xx. */
export async function call(base, path, { method = 'GET', body, headers = {}, timeoutMs = CLOUD_MS, fetchFn = globalThis.fetch, soft = true } = {}) {
  if (typeof fetchFn !== 'function') return { ok: false, status: 0, why: 'no_fetch' };
  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer = null;
  const late = new Promise((res) => { timer = setTimeout(() => { if (ac) ac.abort(); res({ ok: false, status: 0, why: 'timeout' }); }, timeoutMs); });
  const go = (async () => {
    try {
      const r = await fetchFn(base + path + (soft ? (path.includes('?') ? '&' : '?') + 'soft=1' : ''), { method, headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body), signal: ac ? ac.signal : undefined });
      let data = null;
      try { data = await r.json(); } catch { data = null; }
      if (!r.ok) return { ok: false, status: r.status, data, why: (data && data.why) || `http_${r.status}` };
      if (data && data.ok === false) return { ok: false, status: r.status, data, why: data.why || 'refused' };   // a soft "no"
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
  /** This hero's key as stored ({ pub, heroKey, priv (JWK), rev }), made first if it has none. null when it cannot be. */
  async function exportRec(charId) {
    try { await keyFor(charId); } catch { return null; }
    const rec = read()[String(charId)];
    return rec ? JSON.parse(JSON.stringify(rec)) : null;
  }
  /** Use a key from a backup for hero `charId` (a restore). Checked first: the public key hashes to the hero key and the
   *  private key signs for it. false (nothing changed) when it does not check out. */
  async function importRec(charId, rec) {
    if (!(await checkRec(rec))) return false;
    const id = String(charId), all = read();
    const cur = all[id];
    all[id] = { pub: rec.pub, heroKey: rec.heroKey, priv: rec.priv, rev: Math.max(rec.rev | 0, cur && cur.heroKey === rec.heroKey ? cur.rev | 0 : 0) };
    write(all);
    cache.delete(id);
    return true;
  }
  return { keyFor, exportRec, importRec };
}

/** A key record from a backup code is sound: pub hashes to heroKey, and priv signs what pub verifies. */
export async function checkRec(rec) {
  try {
    if (!rec || typeof rec.pub !== 'string' || typeof rec.heroKey !== 'string' || !rec.priv || typeof rec.priv !== 'object') return false;
    const pubRaw = Uint8Array.from(atob(rec.pub.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((rec.pub.length + 3) % 4)), (c) => c.charCodeAt(0));
    if (b64u(await sha256(pubRaw)) !== rec.heroKey) return false;
    const priv = await crypto.subtle.importKey('jwk', rec.priv, ECDSA, false, ['sign']);
    const pub = await crypto.subtle.importKey('raw', pubRaw, ECDSA, false, ['verify']);
    const msg = new TextEncoder().encode('lr-key-check');
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, priv, msg);
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, sig, msg);
  } catch { return false; }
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
  async function pullHero(heroKey, { timeoutMs: t } = {}) {
    const r = await call(base, `/save/${heroKey}`, opt(t ? { timeoutMs: t } : {}));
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
  return { base, keys, pushHero, pullHero, heroKeyOf, lobbyRegister, lobbyRemove, lobbyLookup, lobbyHost, ice: (o) => getIce({ base, fetchFn, timeoutMs, ...o }) };
}

// ---------------------------------------------------------------- the save path
/**
 * Cloud saves for the game's save path. `cloud` is a client (createCloud) or a Promise of one; `enabled()` is read on
 * every save (Settings, Cloud saves). The local save always happens first and never waits for this.
 *
 *   s.saved(charId, char, { sv, force })   after a local hero save: pushes at most once every SAVE_GAP_MS per hero,
 *                                           and at once with force (logout, a zone change)
 *   s.flush(charId)                         send what is waiting now (nothing when nothing changed since the last push)
 *   s.status(charId)                        { at, rev, heroKey, ok, why, tried } of the last cloud save, or null
 *   s.pull(rec)                             a backup's hero from the cloud: { ok, char, sv, at } | { ok: false, why }
 *
 * The blob is { k: 'lrcloud', f: 1, sv, at, char } (char: the stored hero, CHAR_KEY schema). A failed push is only
 * noted; the next save tries again. Nothing the cloud answers ever changes a hero on this device.
 */
export function createSaveSync({ cloud, storage = defaultStore(), now = () => Date.now(), enabled = () => true, gapMs = SAVE_GAP_MS } = {}) {
  const ready = Promise.resolve(cloud).catch(() => null);
  const readSt = () => { try { return JSON.parse(storage.getItem(STATUS) || '{}') || {}; } catch { return {}; } };
  const writeSt = (all) => { try { storage.setItem(STATUS, JSON.stringify(all)); } catch { /* full or blocked */ } };
  const last = new Map();       // charId -> ms of the last push started this session
  const pending = new Map();    // charId -> { char, sv } not yet sent
  const busy = new Map();       // charId -> the push in flight
  let pushes = 0;
  function send(id) {
    if (busy.has(id)) return busy.get(id).then(() => (pending.has(id) ? send(id) : null));   // one in flight per hero; the newest goes next
    const p = pending.get(id);
    if (!p) return Promise.resolve(null);
    pending.delete(id); last.set(id, now());
    const go = (async () => {
      const c = await ready;
      let r = { ok: false, why: 'no_cloud' };
      try {
        if (c) { pushes++; r = await c.pushHero(id, JSON.stringify({ k: 'lrcloud', f: 1, sv: p.sv | 0, at: now(), char: p.char })); }
      } catch { r = { ok: false, why: 'error' }; }
      const all = readSt(), prev = all[id] || {};
      all[id] = r.ok ? { at: now(), rev: r.rev, heroKey: r.heroKey, ok: true, tried: now() } : { ...prev, ok: false, why: r.why || 'error', tried: now() };
      writeSt(all);
      return r;
    })();
    busy.set(id, go);
    go.finally(() => busy.delete(id));
    return go;
  }
  function saved(charId, char, { sv = 0, force = false } = {}) {
    if (charId == null || !char || !enabled()) return null;
    const id = String(charId);
    pending.set(id, { char: JSON.parse(JSON.stringify(char)), sv });
    const t = last.get(id);
    if (!force && t != null && now() - t < gapMs) return null;   // the next save past the minute sends the newest one
    return send(id);
  }
  const flush = (charId) => (charId != null && pending.has(String(charId)) && enabled() ? send(String(charId)) : null);
  const status = (charId) => readSt()[String(charId)] || null;
  async function pull(rec) {
    const c = await ready;
    if (!c || !rec || typeof rec.heroKey !== 'string') return { ok: false, why: 'no_cloud' };
    const r = await c.pullHero(rec.heroKey, { timeoutMs: PULL_MS });   // the player is waiting on a restore: a slow phone gets longer
    if (!r.ok) return r;
    const b = r.hero;
    if (!b || b.k !== 'lrcloud' || !b.char || typeof b.char !== 'object' || Array.isArray(b.char)) return { ok: false, why: 'bad_blob' };
    return { ok: true, char: b.char, sv: b.sv | 0, at: Number(b.at) || r.at || 0, rev: r.rev };
  }
  return { saved, flush, status, pull, ready, get pushes() { return pushes; } };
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
