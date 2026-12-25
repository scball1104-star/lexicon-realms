// Hero codes (heroes lane, BACKLOG 239 part 2): one account per hero code, as a Durable Object, with no personal data.
//
// The game makes a random hero code on the player's device (src/net/accounts.js) and never sends it. From the code it
// works out two values: the account id (in the path) and the account key (header X-Hero-Auth). The server keeps only the
// SHA-256 of the account key, so neither a log line nor the stored data can be turned back into the code.
//
//   POST   /acct/:id                    {}                                   make the account (the same key again: ok; ACCT_NEW_PER_DAY an address)
//   GET    /acct/:id                                                         { ok, heroes: [{ hid, rev, at, name, cls, level, size }], used, max, bytes, maxBytes }
//   GET    /acct/:id/hero/:hid                                               { ok, hid, rev, at, blob }
//   PUT    /acct/:id/hero/:hid          { base, blob, name, cls, level, force? }   { ok, hid, rev, at }
//   DELETE /acct/:id/hero/:hid          { base, force? }                     { ok }
//
// Last write wins per hero, but only on purpose: a PUT names the rev it started from (`base`, 0 for a hero new to the
// account). When the stored rev is another one, both sides changed since they last agreed: 409 { why: 'conflict', rev,
// at, name, level } and nothing is written. The game shows the player both copies; `force: true` is the player's choice.
//
// Limits: ACCT_HEROES heroes, ACCT_BLOB characters a hero, ACCT_BYTES characters in all, and a small rate per account
// (ACCT_WRITES writes and ACCT_READS reads a minute, in memory: an object woken fresh starts with a full allowance).
// Every "no" is { ok: false, why }; the Worker's ?soft=1 sends the 4xx ones as 200 like every other route.
//
// Making codes (heroes2 lane, Scott 2026-12-25): anyone who finds the address could make codes, so a new account is
// counted against the caller's address (CF-Connecting-IP, which Cloudflare sets on every request; an IPv6 address
// counts by its /64, the block one home gets). ACCT_NEW_PER_DAY new codes in any 24 hours an address, kept in a small
// Durable Object (CodeLimit, binding CODE_LIMIT) named by a hash of the address: it stores only the times of its last
// few makes, never the address, and an alarm clears it a day after its last make. Over the limit:
// 429 { why: 'too_many_codes', retry } (seconds) and nothing is made. Using an existing code is never counted.

export const ACCT_ID_RE = /^[A-Za-z0-9_-]{43}$/;        // base64url SHA-256 (the client's accountIds)
export const ACCT_KEY_RE = /^[A-Za-z0-9_-]{43}$/;
export const HID_RE = /^[A-Za-z0-9_-]{8,24}$/;
export const ACCT_HEROES = 12;                          // six on each of two devices
export const ACCT_BLOB = 120000;                        // the same ceiling as a cloud save (MAX_BLOB in worker.js)
export const ACCT_BYTES = 1000000;                      // every hero under one code together
export const ACCT_WRITES = 30;                          // a minute (the game sends at most one a minute a hero)
export const ACCT_READS = 120;
export const ACCT_NEW_PER_DAY = 5;                      // new codes an address may make in any 24 hours
export const DAY_MS = 86400000;
const MINUTE = 60000;

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const no = (status, why, extra = {}) => json({ ok: false, why, ...extra }, status);
const b64u = (bytes) => {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const sha256 = async (text) => b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const nowOf = (env) => (env && typeof env.clock === 'function' ? env.clock() : Date.now());
const cleanName = (v) => String(v == null ? '' : v).replace(/[^A-Za-z]/g, '').slice(0, 12);
const cleanCls = (v) => String(v == null ? '' : v).replace(/[^a-z]/g, '').slice(0, 16);

/** A minute's allowance: take(n) is false once `max` were taken in the last minute. */
function bucket(max) {
  let start = 0, used = 0;
  return (now) => { if (now - start >= MINUTE) { start = now; used = 0; } if (used >= max) return false; used++; return true; };
}

/** The part of a caller's address that is counted: an IPv4 address whole, an IPv6 one by its first 64 bits (one home's
 *  block; a single device can change the rest at will). An IPv4 address written as IPv6 (::ffff:a.b.c.d) is IPv4. */
export function ipBucket(ip) {
  const s = String(ip == null ? '' : ip).trim().toLowerCase();
  if (!s) return 'none';
  const quad = /^\d{1,3}(\.\d{1,3}){3}$/;
  if (quad.test(s)) return 'v4:' + s;
  const mapped = s.match(/^::(?:ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) return 'v4:' + mapped[1];
  if (!/^[0-9a-f:]+$/.test(s) || !s.includes(':')) return 'other:' + s.slice(0, 64);
  const [head, tail] = s.includes('::') ? s.split('::') : [s, null];
  const a = head ? head.split(':') : [], b = tail ? tail.split(':') : [];
  const groups = tail == null ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return 'v6:' + groups.slice(0, 4).map((g) => (parseInt(g || '0', 16) || 0).toString(16)).join(':');
}

/** One per counted address: { ok, left } when a make may go ahead (and counts it), else { ok: false, retry } (seconds). */
export class CodeLimit {
  constructor(state, env) { this.state = state; this.env = env || {}; }

  async fetch(req) {
    const st = this.state.storage;
    const now = nowOf(this.env);
    const max = Math.max(1, Number(this.env.ACCT_NEW_PER_DAY) || ACCT_NEW_PER_DAY);
    const times = ((await st.get('t')) || []).filter((x) => Number.isFinite(x) && now - x < DAY_MS);
    if (req.method !== 'POST') return json({ ok: true, used: times.length, max });
    if (times.length >= max) return json({ ok: false, why: 'too_many_codes', retry: Math.max(1, Math.ceil((times[0] + DAY_MS - now) / 1000)) });
    times.push(now);
    await st.put('t', times);
    if (st.setAlarm) await st.setAlarm(now + DAY_MS + 1000);
    return json({ ok: true, left: max - times.length });
  }

  // a day after the last make, nothing is left to count: clear the object (reads also drop old times, so an early or
  // late alarm is harmless)
  async alarm() {
    const st = this.state.storage;
    const now = nowOf(this.env);
    const times = ((await st.get('t')) || []).filter((x) => Number.isFinite(x) && now - x < DAY_MS);
    if (!times.length) await st.delete('t');
    else { await st.put('t', times); if (st.setAlarm) await st.setAlarm(times[times.length - 1] + DAY_MS + 1000); }
  }
}

/** Count one new code against the caller's address (CF-Connecting-IP). { ok } | { ok: false, why, retry? } */
async function takeNewCode(req, env) {
  if (!env || !env.CODE_LIMIT) return { ok: false, why: 'no_limit' };   // never make codes with no count
  const name = await sha256('lr-acct-ip-v1|' + ipBucket(req.headers.get('CF-Connecting-IP')));
  const r = await env.CODE_LIMIT.get(env.CODE_LIMIT.idFromName(name)).fetch(new Request('https://limit/take', { method: 'POST' }));
  try { return await r.json(); } catch { return { ok: false, why: 'no_limit' }; }
}

async function readBody(req, limit) {
  const text = await req.text();
  if (text.length > limit) return { tooBig: true };
  if (!text) return { body: {} };
  try { const o = JSON.parse(text); return { body: o && typeof o === 'object' && !Array.isArray(o) ? o : null }; } catch { return { body: null }; }
}

export class HeroAccount {
  constructor(state, env) {
    this.state = state; this.env = env || {};
    this.writes = bucket(Number(this.env.ACCT_WRITES) || ACCT_WRITES);
    this.reads = bucket(Number(this.env.ACCT_READS) || ACCT_READS);
  }

  async fetch(req) {
    const parts = new URL(req.url).pathname.split('/').filter(Boolean);   // acct, id, [hero, hid]
    const st = this.state.storage;
    const now = nowOf(this.env);
    const hid = parts[2] === 'hero' ? parts[3] : null;
    if (parts.length > 4 || (parts.length > 2 && (parts[2] !== 'hero' || !HID_RE.test(String(hid))))) return no(400, 'bad_path');
    const key = req.headers.get('X-Hero-Auth') || '';
    if (!ACCT_KEY_RE.test(key)) return no(401, 'no_auth');
    const write = req.method !== 'GET';
    if (!(write ? this.writes : this.reads)(now)) return no(429, 'slow_down', { retry: 60 });
    const meta = await st.get('meta');
    const keyHash = await sha256(key);

    if (!hid) {
      if (req.method === 'POST') {
        if (meta) return meta.keyHash === keyHash ? json({ ok: true, made: meta.made, existed: true }) : no(403, 'not_yours');
        const lim = await takeNewCode(req, this.env);                      // heroes2: new codes an address may make
        if (!lim.ok) return lim.why === 'too_many_codes' ? no(429, 'too_many_codes', { retry: lim.retry }) : no(503, lim.why || 'no_limit');
        const m = { v: 1, keyHash, made: now, heroes: {}, bytes: 0 };
        await st.put('meta', m);
        return json({ ok: true, made: now });
      }
      if (req.method !== 'GET') return no(405, 'method');
      if (!meta) return no(404, 'no_account');
      if (meta.keyHash !== keyHash) return no(403, 'not_yours');
      const heroes = Object.entries(meta.heroes).map(([h, x]) => ({ hid: h, rev: x.rev, at: x.at, name: x.name, cls: x.cls, level: x.level, size: x.size }));
      return json({ ok: true, heroes, used: heroes.length, max: ACCT_HEROES, bytes: meta.bytes | 0, maxBytes: ACCT_BYTES });
    }

    if (!meta) return no(404, 'no_account');
    if (meta.keyHash !== keyHash) return no(403, 'not_yours');
    const cur = meta.heroes[hid] || null;
    if (req.method === 'GET') {
      if (!cur) return no(404, 'no_hero');
      const rec = await st.get('h:' + hid);
      if (!rec) return no(404, 'no_hero');
      return json({ ok: true, hid, rev: rec.rev, at: rec.at, blob: rec.blob });
    }
    const { body, tooBig } = await readBody(req, ACCT_BLOB + 4096);
    if (tooBig) return no(413, 'too_big');
    if (!body) return no(400, 'bad_body');
    const base = Number.isSafeInteger(body.base) && body.base >= 0 ? body.base : null;
    if (base == null) return no(400, 'bad_body');
    const clash = () => no(409, 'conflict', { rev: cur.rev, at: cur.at, name: cur.name, level: cur.level });
    if (req.method === 'DELETE') {
      if (!cur) return json({ ok: true, gone: true });
      if (cur.rev !== base && body.force !== true) return clash();
      meta.bytes = Math.max(0, (meta.bytes | 0) - (cur.size | 0));
      delete meta.heroes[hid];
      await st.delete('h:' + hid);
      await st.put('meta', meta);
      return json({ ok: true });
    }
    if (req.method !== 'PUT') return no(405, 'method');
    if (typeof body.blob !== 'string' || !body.blob) return no(400, 'bad_body');
    if (body.blob.length > ACCT_BLOB) return no(413, 'too_big');
    if (!cur && Object.keys(meta.heroes).length >= ACCT_HEROES) return no(409, 'full', { max: ACCT_HEROES });
    const bytes = (meta.bytes | 0) - (cur ? cur.size | 0 : 0) + body.blob.length;
    if (bytes > ACCT_BYTES) return no(413, 'account_full', { maxBytes: ACCT_BYTES });
    if (cur && cur.rev !== base && body.force !== true) return clash();
    if (!cur && base !== 0 && body.force !== true) return no(409, 'conflict', { rev: 0, gone: true });   // deleted on another device
    const rev = (cur ? cur.rev : 0) + 1;
    const head = { rev, at: now, name: cleanName(body.name), cls: cleanCls(body.cls), level: Math.max(1, Math.min(99, Number(body.level) | 0 || 1)), size: body.blob.length };
    await st.put('h:' + hid, { rev, at: now, blob: body.blob });
    meta.heroes[hid] = head;
    meta.bytes = bytes;
    await st.put('meta', meta);
    return json({ ok: true, hid, rev, at: now });
  }
}

/** The Worker's route for /acct/...: checks the id, then hands the request to that account's object. */
export async function accountRoute(req, env, parts) {
  if (parts.length < 2 || !ACCT_ID_RE.test(parts[1])) return no(400, 'bad_account');
  if (!env.ACCOUNTS) return no(503, 'no_store');
  return env.ACCOUNTS.get(env.ACCOUNTS.idFromName(parts[1])).fetch(req);
}
