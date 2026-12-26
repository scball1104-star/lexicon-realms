// Hero codes (heroes lane, BACKLOG 239 part 2; behind ?accounts=1): your heroes on every device, with no email and no
// password. The server half is server/src/accounts.js.
//
// A hero code is 16 letters and digits (XXXX-XXXX-XXXX-XXXX): 15 random ones from CODE_ABC and one check character, so a
// mistyped code is caught on the device before anything is asked of the server. The game never sends the code: it sends
// an account id (in the path) and an account key (header X-Hero-Auth), both SHA-256 of the code with their own prefix.
// The account record (ACCOUNT_KEY) holds only those two. Since the heroes2 lane (Scott 2026-12-25) the device that made
// the code, or had it typed in, also keeps the code itself under its own key (CODE_KEY), so the panel can show it again
// (Show my code) until the player forgets it there. The code is never logged and never sent: no call carries it.
//
//   const A = createAccounts({ storage, base, fetchFn })
//   A.make()            -> { ok, code, rec }          a new code (the account exists on the server; not kept yet)
//   A.keep(rec, code)                                 the player wrote the code down: this device uses it from now on
//   A.myCode()          -> code | null                the code this device keeps (only when it opens this account)
//   A.forgetCode()                                    this device stops keeping the code (it still uses the account)
//   A.use(text)         -> { ok, heroes } | { ok: false, why }   a code from another device
//   A.account() / A.forget()                          this device's account record, or none
//   A.index()           -> { ok, heroes }             what is saved under the code
//   A.push(charId, char, { force }) -> { ok, rev } | { ok: false, why, remote }
//   A.pull(hid)         -> { ok, char, rev, at }
//   A.remove(hid, { force })                          take a hero out from under the code (not off any device)
//   A.saved(charId, char, { force })                  the save path: at most one push a minute a hero
//   planSync(local, remote, rec) -> rows             what to do for every hero (pure; see below)
//
// Nothing here throws into the game, and nothing here writes a hero list: the panel (src/ui/accounts_ui.js) does that
// through the hero store, after the player's choice or for a hero that changed on one side only.

export const CODE_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no 0, 1, I, L, O: the room code alphabet
export const CODE_LEN = 16;
/** The Worker the cloud saves use (the cloud client's CLOUD_DEFAULT; qa/tests/heroes.test.mjs keeps them equal). */
export const ACCOUNTS_DEFAULT = 'https://lexicon-realms-backend.lexiconrealms.workers.dev';
export const ACCOUNT_KEY = 'lexicon_realms.account';
/** The hero code itself, on the device that made it or had it typed in (heroes2: Show my code). Never sent anywhere. */
export const CODE_KEY = 'lexicon_realms.hero_code';
export const ACCOUNT_MS = 6000;
export const PUSH_GAP_MS = 60000;
const enc = new TextEncoder();
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** Is the hero code feature on for this page: ?accounts=1 only (local; not on the live site until Scott says). */
export const accountsOn = (q) => !!q && q.get('accounts') === '1';
/** ?cloudurl= may point only at this machine (a dev backend); anything else uses the built-in address. */
export function accountsBase(q) {
  const v = q && q.get('cloudurl');
  if (v) {
    try {
      const u = new URL(v);
      if (/^https?:$/.test(u.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) return u.origin;
    } catch { /* not a URL */ }
  }
  return ACCOUNTS_DEFAULT;
}

// ---------------------------------------------------------------- the code
const checkChar = (body) => { let s = 0; for (let i = 0; i < body.length; i++) s += (i + 1) * CODE_ABC.indexOf(body[i]); return CODE_ABC[s % CODE_ABC.length]; };
/** A new hero code (uniform over CODE_ABC: bytes past the last whole multiple are thrown back). */
export function makeCode(rand = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  let body = '';
  const cap = 256 - (256 % CODE_ABC.length);
  while (body.length < CODE_LEN - 1) for (const b of rand(32)) { if (b < cap && body.length < CODE_LEN - 1) body += CODE_ABC[b % CODE_ABC.length]; }
  return body + checkChar(body);
}
/** XXXX-XXXX-XXXX-XXXX */
export const showCode = (code) => String(code).replace(/(.{4})(?=.)/g, '$1-');
/** Read a typed code: spaces, dashes and case do not matter. { ok, code } | { ok: false, why: 'empty' | 'length' | 'letters' | 'check' } */
export function readCode(text) {
  const flat = String(text == null ? '' : text).toUpperCase().replace(/[\s-]+/g, '');
  if (!flat) return { ok: false, why: 'empty' };
  if (![...flat].every((c) => CODE_ABC.includes(c))) return { ok: false, why: 'letters' };
  if (flat.length !== CODE_LEN) return { ok: false, why: 'length' };
  if (checkChar(flat.slice(0, -1)) !== flat.slice(-1)) return { ok: false, why: 'check' };
  return { ok: true, code: flat };
}
const b64u = (bytes) => {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const sha = async (text) => b64u(await crypto.subtle.digest('SHA-256', enc.encode(text)));
/** The two values the server sees for a code. The code itself never leaves the device. */
export async function accountIds(code) {
  return { id: await sha(`lr-acct-id-v1|${code}`), key: await sha(`lr-acct-key-v1|${code}`) };
}

// ---------------------------------------------------------------- a hero's fingerprint (changed since the last sync?)
const VOLATILE = new Set(['savedAt', 'ws', 'played', 'lastPlayedSeq', 'hp', 'res', 'cdLeft', 'auras']);
function fnv(text) { let h = 0x811c9dc5; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); }
/** A short fingerprint of a stored hero: changes when the hero does (level, XP, gear, quests...), not with the clock. */
export function fpOf(c) {
  if (!isObj(c)) return '';
  const s = isObj(c.state) ? Object.fromEntries(Object.entries(c.state).filter(([k]) => !VOLATILE.has(k))) : null;
  return fnv(JSON.stringify([c.name, c.cls, c.level | 0, c.xp | 0, s]));
}
const levelOf = (c) => (isObj(c && c.state) && c.state.level) || (c && c.level) || 1;
/** What a hero looks like under the code: { k, f, at, char } (char: the stored hero without this device's id and stamp). */
export function heroBlob(c, now = Date.now()) {
  const { id, ws, ...char } = c;
  void id; void ws;
  return JSON.stringify({ k: 'lracct', f: 1, sv: 2, at: now, char });
}
export function readBlob(text) {
  let o = null;
  try { o = JSON.parse(text); } catch { return null; }
  return isObj(o) && o.k === 'lracct' && isObj(o.char) && typeof o.char.name === 'string' && typeof o.char.cls === 'string' ? { char: o.char, sv: o.sv | 0, at: Number(o.at) || 0 } : null;
}
const newHid = () => b64u(crypto.getRandomValues(new Uint8Array(12)));

/**
 * What to do for every hero (pure). local: [stored hero] on this device. remote: the index's heroes. rec: this device's
 * account record ({ links: { [localId]: { hid, rev, fp } }, dropped: [hid] }). Rows:
 *   { kind: 'new_here', c }                 only on this device: upload it
 *   { kind: 'up', c, link, r }              changed here only: upload it
 *   { kind: 'down', c, link, r }            changed under the code only (another device): take it
 *   { kind: 'conflict', c, link, r }        changed on both sides since they last agreed: the player chooses
 *   { kind: 'same', c, link, r }
 *   { kind: 'gone', c, link }               it was taken out from under the code on another device
 *   { kind: 'only_there', r }               under the code, not on this device (dropped: deleted here on purpose)
 * deletedHere: hids whose local hero is gone from this device since the last sync (the panel adds them to `dropped`).
 */
export function planSync(local, remote, rec) {
  const links = (rec && rec.links) || {};
  const dropped = new Set((rec && rec.dropped) || []);
  const byHid = new Map((remote || []).map((r) => [r.hid, r]));
  const used = new Set();
  const rows = [];
  for (const c of local || []) {
    const link = links[c.id];
    if (!link) { rows.push({ kind: 'new_here', c }); continue; }
    const r = byHid.get(link.hid);
    used.add(link.hid);
    if (!r) { rows.push(link.rev > 0 ? { kind: 'gone', c, link } : { kind: 'new_here', c }); continue; }
    const here = fpOf(c) !== link.fp, there = r.rev !== link.rev;
    rows.push({ kind: here && there ? 'conflict' : here ? 'up' : there ? 'down' : 'same', c, link, r });
  }
  const ids = new Set((local || []).map((c) => String(c.id)));
  const deletedHere = Object.entries(links).filter(([id]) => !ids.has(String(id))).map(([, l]) => l.hid);
  for (const r of remote || []) if (!used.has(r.hid)) rows.push({ kind: 'only_there', r, dropped: dropped.has(r.hid) || deletedHere.includes(r.hid) });
  return { rows, deletedHere };
}

// ---------------------------------------------------------------- the client
export function createAccounts({ storage, base = ACCOUNTS_DEFAULT, fetchFn = globalThis.fetch, timeoutMs = ACCOUNT_MS, now = () => Date.now(), gapMs = PUSH_GAP_MS } = {}) {
  const readRec = () => {
    try { const o = JSON.parse((storage && storage.getItem(ACCOUNT_KEY)) || 'null'); return isObj(o) && o.v === 1 && typeof o.id === 'string' && typeof o.key === 'string' ? { links: {}, dropped: [], ...o } : null; } catch { return null; }
  };
  const writeRec = (rec) => { try { storage.setItem(ACCOUNT_KEY, JSON.stringify(rec)); return true; } catch { return false; } };

  async function call(rec, path, { method = 'GET', body } = {}) {
    if (typeof fetchFn !== 'function') return { ok: false, why: 'no_fetch' };
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer = null;
    const late = new Promise((res) => { timer = setTimeout(() => { if (ac) ac.abort(); res({ ok: false, why: 'timeout' }); }, timeoutMs); });
    const go = (async () => {
      try {
        const r = await fetchFn(`${base}/acct/${rec.id}${path}?soft=1`, { method, headers: { 'X-Hero-Auth': rec.key, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
          body: body === undefined ? undefined : JSON.stringify(body), signal: ac ? ac.signal : undefined });
        let data = null;
        try { data = await r.json(); } catch { data = null; }
        if (!r.ok) return { ok: false, why: (data && data.why) || `http_${r.status}`, data };
        if (!data || data.ok === false) return { ok: false, why: (data && data.why) || 'bad_answer', data };
        return { ok: true, data };
      } catch (e) { return { ok: false, why: e && e.name === 'AbortError' ? 'timeout' : 'unreachable' }; }
    })();
    try { return await Promise.race([go, late]); } finally { clearTimeout(timer); }
  }

  async function make() {
    const code = makeCode();
    const ids = await accountIds(code);
    const rec = { v: 1, ...ids, made: now(), links: {}, dropped: [] };
    const r = await call(rec, '', { method: 'POST', body: {} });
    return r.ok ? { ok: true, code, rec } : { ok: false, why: r.why };
  }
  const writeCode = (code) => { try { storage.setItem(CODE_KEY, JSON.stringify({ v: 1, code })); return true; } catch { return false; } };
  const keep = (rec, code) => { const ok = writeRec({ ...rec, kept: now() }); if (ok && code && readCode(code).ok) writeCode(readCode(code).code); return ok; };
  /** The code this device keeps, only when it still opens this device's account (a stale or edited one is not shown). */
  async function myCode() {
    const rec = readRec();
    if (!rec) return null;
    let o = null;
    try { o = JSON.parse((storage && storage.getItem(CODE_KEY)) || 'null'); } catch { return null; }
    const c = isObj(o) && o.v === 1 ? readCode(o.code) : { ok: false };
    if (!c.ok) return null;
    return (await accountIds(c.code)).id === rec.id ? c.code : null;
  }
  const forgetCode = () => { try { storage.removeItem(CODE_KEY); return true; } catch { return false; } };
  async function use(text) {
    const c = readCode(text);
    if (!c.ok) return c;
    const rec = { v: 1, ...(await accountIds(c.code)), made: now(), links: {}, dropped: [] };
    const r = await call(rec, '');
    if (!r.ok) return { ok: false, why: r.why };
    if (writeRec(rec)) writeCode(c.code);
    return { ok: true, heroes: r.data.heroes || [] };
  }
  const account = () => readRec();
  const forget = () => { forgetCode(); try { storage.removeItem(ACCOUNT_KEY); return true; } catch { return false; } };
  async function index() {
    const rec = readRec();
    if (!rec) return { ok: false, why: 'no_account' };
    const r = await call(rec, '');
    return r.ok ? { ok: true, heroes: r.data.heroes || [], used: r.data.used, max: r.data.max } : { ok: false, why: r.why };
  }
  /** Change this device's record (read fresh, so two calls in flight never undo each other). */
  const editRec = (fn) => { const rec = readRec(); if (!rec) return null; fn(rec); writeRec(rec); return rec; };

  async function push(charId, char, { force = false } = {}) {
    const rec = readRec();
    if (!rec || !isObj(char)) return { ok: false, why: 'no_account' };
    const link = rec.links[charId] || { hid: newHid(), rev: 0 };
    const r = await call(rec, `/hero/${link.hid}`, { method: 'PUT', body: { base: link.rev, force, blob: heroBlob(char, now()), name: char.name, cls: char.cls, level: levelOf(char) } });
    if (!r.ok) {
      if (r.why === 'conflict') {
        const remote = r.data ? { rev: r.data.rev | 0, at: r.data.at || 0, name: r.data.name, level: r.data.level, gone: !!r.data.gone } : null;
        editRec((x) => { x.links[charId] = { ...link, conflict: remote || { rev: -1 } }; });
        return { ok: false, why: 'conflict', remote };
      }
      return { ok: false, why: r.why };
    }
    editRec((x) => { x.links[charId] = { hid: link.hid, rev: r.data.rev, fp: fpOf(char), at: r.data.at }; x.dropped = (x.dropped || []).filter((h) => h !== link.hid); });
    return { ok: true, rev: r.data.rev, hid: link.hid };
  }
  async function pull(hid) {
    const rec = readRec();
    if (!rec) return { ok: false, why: 'no_account' };
    const r = await call(rec, `/hero/${hid}`);
    if (!r.ok) return { ok: false, why: r.why };
    const b = readBlob(r.data.blob);
    return b ? { ok: true, char: b.char, sv: b.sv, rev: r.data.rev, at: r.data.at, hid } : { ok: false, why: 'bad_blob' };
  }
  /** After a pull was stored as local hero `charId`: they agree now. */
  const linked = (charId, hid, rev, char) => editRec((x) => { x.links[charId] = { hid, rev, fp: fpOf(char), at: now() }; x.dropped = (x.dropped || []).filter((h) => h !== hid); });
  const unlink = (charId) => editRec((x) => { delete x.links[charId]; });
  const drop = (hids) => editRec((x) => { const d = new Set(x.dropped || []); for (const h of hids) d.add(h); x.dropped = [...d]; for (const [id, l] of Object.entries(x.links)) if (d.has(l.hid)) delete x.links[id]; });
  async function remove(hid, { force = false } = {}) {
    const rec = readRec();
    if (!rec) return { ok: false, why: 'no_account' };
    const base = (Object.values(rec.links).find((l) => l.hid === hid) || {}).rev;
    const r = await call(rec, `/hero/${hid}`, { method: 'DELETE', body: { base: base | 0, force } });
    if (r.ok) editRec((x) => { for (const [id, l] of Object.entries(x.links)) if (l.hid === hid) delete x.links[id]; x.dropped = (x.dropped || []).filter((h) => h !== hid); });
    return r.ok ? { ok: true } : { ok: false, why: r.why };
  }

  // the save path: after a local save, at most one push a minute a hero (force: logout, a zone change). A hero waiting
  // on the player's choice (a conflict) is not pushed; onConflict(charId, remote) tells the game once.
  const last = new Map(), busy = new Map();
  let onConflict = null;
  function saved(charId, char, { force = false } = {}) {
    const rec = readRec();
    if (!rec || charId == null || !isObj(char)) return null;
    const link = rec.links[charId];
    if (link && link.conflict) return null;
    if (link && link.fp === fpOf(char)) return null;               // nothing new since it was last sent
    const id = String(charId), t = last.get(id);
    if (!force && t != null && now() - t < gapMs) return null;
    if (busy.has(id)) return null;
    last.set(id, now());
    const p = push(charId, char).then((r) => { if (!r.ok && r.why === 'conflict' && onConflict) { try { onConflict(charId, r.remote); } catch { /* notice only */ } } return r; });
    busy.set(id, p);
    p.finally(() => busy.delete(id));
    return p;
  }
  return { base, make, keep, myCode, forgetCode, use, account, forget, index, push, pull, linked, unlink, drop, remove, saved,
    set onConflict(fn) { onConflict = fn; }, get onConflict() { return onConflict; } };
}
