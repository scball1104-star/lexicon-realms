// Lexicon Realms backend: a Cloudflare Worker plus two Durable Object classes (server/README.md).
//
//   GET    /health                    { ok, v }
//   GET    /ice                       { iceServers, relay, ttl }   STUN always; TURN only when the relay is configured
//   PUT    /save/:heroKey             { pub?, rev, blob, sig }     a write signed by the hero's own key (ECDSA P-256)
//   GET    /save/:heroKey             { rev, blob, at }
//   POST   /lobby/:code               { name, version, players, ttl? }  host registers or refreshes (X-Lobby-Token)
//   GET    /lobby/:code               { code, name, version, players, expiresAt }   404 once it expires
//   DELETE /lobby/:code               host takes it down (X-Lobby-Token)
//   /acct/:id[/hero/:hid]             hero codes (heroes lane, BACKLOG 239): server/src/accounts.js has the routes
//
// ?soft=1 on any route (cloud_live): an expected "no" (no save yet, no game with that code, a stale or taken write)
// answers 200 with { ok: false, why } instead of 4xx, so a browser does not log it as a failed load. Same body either way.
//
// No secrets live here. TURN credentials come from Worker secrets that only Scott sets (README "Deploy").
// Every handler is plain Web API (Request, Response, crypto.subtle), so the same file runs in the Workers runtime
// and in the Node stand-in (server/local.mjs) the tests use.

import { HeroAccount, CodeLimit, accountRoute } from './accounts.js';
export { HeroAccount };                  // heroes lane: the hero code accounts (a Durable Object class wrangler must see here)
export { CodeLimit };                    // heroes2 lane: new hero codes an address may make in a day (server/src/accounts.js)

export const API_VERSION = 1;
export const MAX_BLOB = 120000;          // characters of hero JSON (a hero save is a few KB; this is the ceiling)
export const LOBBY_TTL = 120;            // seconds an entry lives without a refresh
export const LOBBY_TTL_MAX = 600;
const CODE_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // the same alphabet as src/net/transport.js room codes
const HERO_KEY_RE = /^[A-Za-z0-9_-]{43}$/;            // base64url SHA-256 of the hero's public key

// ---------------------------------------------------------------- shared helpers (the client has the same ones)
export const b64u = (bytes) => {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const unb64u = (str) => {
  const s = atob(String(str).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(str).length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
export const sha256 = async (data) => new Uint8Array(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? new TextEncoder().encode(data) : data));
/** The exact text a save signature covers. src/net/cloud.js builds the same string (a test holds them equal). */
export const saveMessage = (heroKey, rev, blobHash) => `lr-save-v1|${heroKey}|${rev}|${blobHash}`;
export const validCode = (c) => typeof c === 'string' && c.length >= 5 && c.length <= 12 && [...c].every((x) => CODE_ABC.includes(x));

const nowOf = (env) => (env && typeof env.clock === 'function' ? env.clock() : Date.now());

function cors(env, req) {
  const allow = String((env && env.ALLOWED_ORIGINS) || '*');
  const origin = req.headers.get('Origin') || '';
  const list = allow.split(',').map((s) => s.trim()).filter(Boolean);
  const ok = list.includes('*') ? '*' : list.includes(origin) ? origin : list[0] || '*';
  return {
    'Access-Control-Allow-Origin': ok,
    'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Lobby-Token, X-Hero-Auth',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
const err = (status, why, headers) => json({ ok: false, why }, status, headers);
async function readJson(req, limit) {
  const text = await req.text();
  if (text.length > limit) return { tooBig: true };
  try { return { body: JSON.parse(text) }; } catch { return { body: null }; }
}

// ---------------------------------------------------------------- the Worker
export default {
  async fetch(req, env) {
    const h = cors(env, req);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const url = new URL(req.url);
    const parts = url.pathname.split('/').filter(Boolean);
    let res;
    try {
      if (parts[0] === 'health' && parts.length === 1) res = json({ ok: true, v: API_VERSION });
      else if (parts[0] === 'ice' && parts.length === 1 && req.method === 'GET') res = await iceServers(env);
      else if (parts[0] === 'save' && parts.length === 2) {
        if (!HERO_KEY_RE.test(parts[1])) res = err(400, 'bad_key');
        else if (!env.SAVES) res = err(503, 'no_store');
        else res = await env.SAVES.get(env.SAVES.idFromName(parts[1])).fetch(req);
      } else if (parts[0] === 'lobby' && parts.length === 2) {
        const code = parts[1].toUpperCase();
        if (!validCode(code)) res = err(400, 'bad_code');
        else if (!env.LOBBY) res = err(503, 'no_store');
        else res = await env.LOBBY.get(env.LOBBY.idFromName(code)).fetch(req);
      } else if (parts[0] === 'acct') res = await accountRoute(req, env, parts);   // heroes lane: hero codes
      else res = err(404, 'not_found');
    } catch (e) {
      res = err(500, 'server_error');
    }
    // ?soft=1: a 4xx answer is still { ok: false, why }, sent as 200 (the client reads ok, not the status)
    const soft = url.searchParams.get('soft') === '1' && res.status >= 400 && res.status < 500;
    // copy the CORS headers onto whatever the object answered
    const out = soft ? new Response(res.body, { status: 200, headers: res.headers }) : new Response(res.body, res);
    for (const [k, v] of Object.entries(h)) out.headers.set(k, v);
    return out;
  },
};

// ---------------------------------------------------------------- ICE: STUN always, TURN when Scott has set it up
export const STUN = [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }];
export const TURN_TTL = 4 * 3600;

export async function iceServers(env, fetchFn = globalThis.fetch) {
  const ttl = Math.max(600, Math.min(86400, Number(env.TURN_TTL) || TURN_TTL));
  // 1. Cloudflare Realtime TURN (free tier): a TURN key id and its API token, both Worker secrets
  if (env.CF_TURN_KEY_ID && env.CF_TURN_KEY_TOKEN) {
    try {
      const r = await fetchFn(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.CF_TURN_KEY_ID)}/credentials/generate`, {
        method: 'POST', headers: { Authorization: `Bearer ${env.CF_TURN_KEY_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl }),
      });
      if (r.ok) {
        const d = await r.json();
        const list = Array.isArray(d.iceServers) ? d.iceServers : d.iceServers ? [d.iceServers] : [];
        const turn = list.filter((s) => s && s.urls && s.username && s.credential);
        if (turn.length) return json({ iceServers: [...STUN, ...turn], relay: true, ttl, via: 'cloudflare' });
      }
    } catch { /* fall through to STUN only */ }
    return json({ iceServers: STUN, relay: false, ttl: 0, via: 'stun', why: 'turn_unavailable' });
  }
  // 2. a self-hosted coturn with use-auth-secret (TURN REST credentials): TURN_URLS plain var, TURN_SECRET secret
  if (env.TURN_SECRET && env.TURN_URLS) {
    const urls = String(env.TURN_URLS).split(',').map((s) => s.trim()).filter(Boolean);
    const { username, credential } = await coturnCredential(env.TURN_SECRET, Math.floor(nowOf(env) / 1000) + ttl);
    return json({ iceServers: [...STUN, { urls, username, credential }], relay: true, ttl, via: 'coturn' });
  }
  // 3. no relay configured (today): STUN only, exactly the path the game already uses
  return json({ iceServers: STUN, relay: false, ttl: 0, via: 'stun' });
}

/** coturn's TURN REST scheme: username "<expiry unix seconds>:<name>", credential base64(HMAC-SHA1(secret, username)). */
export async function coturnCredential(secret, expiry, name = 'realms') {
  const username = `${expiry}:${name}`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(username)));
  let s = '';
  for (const b of mac) s += String.fromCharCode(b);
  return { username, credential: btoa(s) };
}

// ---------------------------------------------------------------- cloud saves: one object per hero key
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' };

export class HeroSave {
  constructor(state, env) { this.state = state; this.env = env || {}; }

  async fetch(req) {
    const key = new URL(req.url).pathname.split('/').filter(Boolean)[1];
    const st = this.state.storage;
    if (req.method === 'GET') {
      const rec = await st.get('rec');
      if (!rec) return err(404, 'no_save');
      return json({ ok: true, rev: rec.rev, blob: rec.blob, at: rec.at });
    }
    if (req.method !== 'PUT') return err(405, 'method');
    const { body, tooBig } = await readJson(req, MAX_BLOB + 4096);
    if (tooBig) return err(413, 'too_big');
    if (!body || typeof body.blob !== 'string' || typeof body.sig !== 'string' || !Number.isSafeInteger(body.rev) || body.rev < 1) return err(400, 'bad_body');
    if (body.blob.length > MAX_BLOB) return err(413, 'too_big');
    const rec = await st.get('rec');
    // the public key: stored on the first write; on that first write it must hash to the hero key (no claiming a key you do not hold)
    let pub = rec && rec.pub;
    if (!pub) {
      if (typeof body.pub !== 'string') return err(400, 'no_pub');
      let raw;
      try { raw = unb64u(body.pub); } catch { return err(400, 'bad_pub'); }
      if (b64u(await sha256(raw)) !== key) return err(403, 'key_mismatch');
      pub = body.pub;
    } else if (body.pub && body.pub !== pub) return err(403, 'key_mismatch');
    let ok = false;
    try {
      const k = await crypto.subtle.importKey('raw', unb64u(pub), ECDSA, false, ['verify']);
      const msg = new TextEncoder().encode(saveMessage(key, body.rev, b64u(await sha256(body.blob))));
      ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, unb64u(body.sig), msg);
    } catch { ok = false; }
    if (!ok) return err(403, 'bad_sig');
    // a replayed or older write never overwrites a newer one
    if (rec && body.rev <= rec.rev) return json({ ok: false, why: 'stale_rev', rev: rec.rev }, 409);
    const at = nowOf(this.env);
    await st.put('rec', { pub, rev: body.rev, blob: body.blob, at });
    return json({ ok: true, rev: body.rev, at });
  }
}

// ---------------------------------------------------------------- lobby: one object per game code
export class LobbyRoom {
  constructor(state, env) { this.state = state; this.env = env || {}; }

  async live() {
    const e = await this.state.storage.get('entry');
    if (!e) return null;
    if (nowOf(this.env) >= e.expiresAt) { await this.state.storage.delete('entry'); return null; }
    return e;
  }

  async fetch(req) {
    const code = new URL(req.url).pathname.split('/').filter(Boolean)[1].toUpperCase();
    const st = this.state.storage;
    const e = await this.live();
    const token = req.headers.get('X-Lobby-Token') || '';
    const owns = async () => !!e && !!token && b64u(await sha256(token)) === e.tokenHash;
    if (req.method === 'GET') {
      if (!e) return err(404, 'no_game');
      return json({ ok: true, code, name: e.name, version: e.version, players: e.players, expiresAt: e.expiresAt });
    }
    if (req.method === 'DELETE') {
      if (!e) return json({ ok: true });
      if (!(await owns())) return err(403, 'not_yours');
      await st.delete('entry');
      return json({ ok: true });
    }
    if (req.method !== 'POST') return err(405, 'method');
    const { body, tooBig } = await readJson(req, 2048);
    if (tooBig || !body || typeof body !== 'object') return err(400, 'bad_body');
    if (e && !(await owns())) return err(409, 'taken');
    const now = nowOf(this.env);
    const ttl = Math.max(10, Math.min(LOBBY_TTL_MAX, Number(body.ttl) || LOBBY_TTL));
    let fresh = null, tokenHash = e && e.tokenHash;
    if (!e) {
      const raw = new Uint8Array(24);
      crypto.getRandomValues(raw);
      fresh = b64u(raw);
      tokenHash = b64u(await sha256(fresh));
    }
    const entry = {
      name: String(body.name || '').replace(/[^\p{L}\p{N} '-]/gu, '').trim().slice(0, 16),
      version: String(body.version || '').slice(0, 40),
      players: Math.max(0, Math.min(99, Number(body.players) | 0)),
      expiresAt: now + ttl * 1000,
      tokenHash,
    };
    await st.put('entry', entry);
    if (st.setAlarm) await st.setAlarm(entry.expiresAt);
    return json({ ok: true, code, expiresAt: entry.expiresAt, ttl, ...(fresh ? { token: fresh } : {}) });
  }

  // the storage alarm clears an entry nobody refreshed (reads also check, so an early or late alarm is harmless)
  async alarm() {
    const e = await this.state.storage.get('entry');
    if (!e) return;
    if (nowOf(this.env) >= e.expiresAt) await this.state.storage.delete('entry');
    else if (this.state.storage.setAlarm) await this.state.storage.setAlarm(e.expiresAt);
  }
}
