// Hero backup codes and files (pure apart from the platform's CompressionStream; Node tests run it as is).
//
//   const code = await encodeHero(char, { shared })     'LR1-z<base64url of deflated JSON>.<crc32 hex>'
//   const r = await decodeHero(text)                     { ok: true, char, shared, sv, at, summary } | { ok: false, reason }
//
// A code is one line of text: a version (LR1), a flag (z = deflate-raw, j = plain JSON when the browser cannot compress),
// the body in base64url, then a CRC-32 of the JSON itself after a dot, so a code cut short or mistyped is caught before
// anything is imported. A .lrhero file holds the same line. Payload: { k: 'lrhero', f: 1, sv, at, char, shared? }
// (sv: the save version the hero is in; char: the stored hero, CHAR_KEY schema; shared: the Shared chest tab, optional).
// Payload f: 2 (cloud_live, 2026-11-28) adds ck: the hero's cloud signing key { pub, heroKey, priv (JWK), rev }, so a
// restored hero keeps cloud-saving on the new device. The prefix stays LR1: an older game reads an f 2 code as before
// and simply ignores ck, and this game still restores every f 1 code.
// Decoding brings an older hero to today's schema (a v1 hero goes through migrateCharV1) and refuses a newer one.
import { migrate, migrateCharV1, SAVE_VERSION, CLASS_IDS } from './save.js';

export const CODE_PREFIX = 'LR1-';
export const CODE_FORMAT = 1;                    // the LR<n>- prefix: what a game must understand to read the code at all
export const PAYLOAD_FORMAT = 2;                 // the payload's f: 1 = hero (and shared), 2 = plus the cloud key (ck)
export const FILE_EXT = '.lrhero';

const enc = new TextEncoder(), dec = new TextDecoder('utf-8', { fatal: true });
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

let CRC = null;
export function crc32(bytes) {
  if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return ((c ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

export function toB64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function fromB64url(text) {
  const b = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

const canZip = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
async function pipe(bytes, stream) {
  const buf = await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer();
  return new Uint8Array(buf);
}
const deflate = (b) => pipe(b, new CompressionStream('deflate-raw'));
const inflate = (b) => pipe(b, new DecompressionStream('deflate-raw'));

/** The Shared chest tab worth carrying (null when it is empty). */
export function sharedWorth(tab) {
  if (!isObj(tab) || tab.bad) return null;
  const items = Array.isArray(tab.items) ? tab.items : [], glyphs = Array.isArray(tab.glyphs) ? tab.glyphs : [];
  if (!items.length && !glyphs.length && !(tab.rows | 0)) return null;
  return { rows: tab.rows | 0, items, glyphs };
}
/** How many things a Shared tab holds (for "12 items"). */
export const sharedCount = (tab) => (tab ? (tab.items || []).length + (tab.glyphs || []).length : 0);

/** A cloud key record worth carrying (the cloud keyring shape in src/net), or null. Its soundness is checked on import. */
export function keyWorth(k) {
  if (!isObj(k) || typeof k.pub !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(String(k.heroKey)) || !isObj(k.priv) || typeof k.priv.d !== 'string') return null;
  return { pub: k.pub, heroKey: k.heroKey, priv: { ...k.priv }, rev: Math.max(0, k.rev | 0) };
}

/** A hero (as stored under CHAR_KEY) as a copy code. opts.shared: the Shared chest tab to carry with it; opts.key: the
 *  hero's cloud signing key (payload f 2). */
export async function encodeHero(char, { shared = null, key = null, now = Date.now(), zip = true } = {}) {
  if (!isObj(char) || !CLASS_IDS.includes(char.cls)) throw new Error('not a hero');
  const sh = sharedWorth(shared), ck = keyWorth(key);
  const payload = { k: 'lrhero', f: ck ? PAYLOAD_FORMAT : 1, sv: SAVE_VERSION, at: now, char, ...(sh ? { shared: sh } : {}), ...(ck ? { ck } : {}) };
  const json = enc.encode(JSON.stringify(payload));
  const crc = crc32(json);
  const z = zip && canZip();
  return `${CODE_PREFIX}${z ? 'z' : 'j'}${toB64url(z ? await deflate(json) : json)}.${crc}`;
}

/** A hero's name, class and level from a decoded or stored hero. */
export function heroSummary(c) {
  const s = isObj(c && c.state) ? c.state : {};
  return { name: c.name, cls: c.cls, level: (s.level | 0) || c.level || 1, gold: s.gold | 0, zoneName: c.zoneName || null };
}

/** A stored hero of save version `sv` in today's shape, or null. */
export function normalizeHero(char, sv) {
  if (!isObj(char) || typeof char.name !== 'string' || !CLASS_IDS.includes(char.cls)) return null;
  if (sv === 1) return migrateCharV1(char);
  if (sv !== SAVE_VERSION) return null;
  const r = migrate({ v: SAVE_VERSION, nextId: (char.id | 0) + 1, seq: 0, chars: [char] });
  return r.bad || !r.data.chars.length ? null : r.data.chars[0];
}

/** Read a code (pasted text, or a .lrhero file's text). Spaces and line breaks inside it are ignored. */
export async function decodeHero(text) {
  const flat = String(text == null ? '' : text).replace(/\s+/g, '');
  if (!flat) return { ok: false, reason: 'Paste a hero code first.' };
  const m = /LR(\d+)-([a-z])([A-Za-z0-9_-]*)\.([0-9a-fA-F]{8})/.exec(flat);
  if (!m) {
    if (/LR\d+-/.test(flat)) return { ok: false, reason: 'The code is damaged or cut short. Copy the whole code and try again.' };
    return { ok: false, reason: 'That is not a hero code. A code starts with LR1-.' };
  }
  if (Number(m[1]) > CODE_FORMAT) return { ok: false, reason: 'This code is from a newer version of the game. Reload the game and try again.' };
  if (m[2] !== 'z' && m[2] !== 'j') return { ok: false, reason: 'That is not a hero code this game can read.' };
  let json;
  try {
    const body = fromB64url(m[3]);
    if (m[2] === 'z' && !canZip()) return { ok: false, reason: 'This browser cannot open a packed code. Try a newer browser.' };
    json = m[2] === 'z' ? await inflate(body) : body;
  } catch { return { ok: false, reason: 'The code is damaged or cut short. Copy the whole code and try again.' }; }
  if (crc32(json) !== m[4].toLowerCase()) return { ok: false, reason: 'The code is damaged (its check does not match). Copy the whole code and try again.' };
  let p;
  try { p = JSON.parse(dec.decode(json)); } catch { return { ok: false, reason: 'The code is damaged or cut short. Copy the whole code and try again.' }; }
  if (!isObj(p) || p.k !== 'lrhero') return { ok: false, reason: 'That is not a hero code.' };
  if ((p.sv | 0) > SAVE_VERSION) return { ok: false, reason: 'This hero was saved by a newer version of the game. Reload the game and try again.' };
  const char = normalizeHero(p.char, p.sv | 0);
  if (!char) return { ok: false, reason: 'The hero in this code cannot be read.' };
  const shared = sharedWorth(p.shared);
  const key = (p.f | 0) >= 2 ? keyWorth(p.ck) : null;   // f 2: the hero's cloud key (an f 1 code has none)
  return { ok: true, char, shared, key, sv: p.sv | 0, at: Number(p.at) || 0, summary: heroSummary(char) };
}

/** A file name for a hero's backup: Ada_L35_2026-11-28.lrhero */
export function backupFileName(c, now = Date.now()) {
  const d = new Date(now), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `${String(c.name || 'hero').replace(/[^A-Za-z]/g, '') || 'hero'}_L${heroSummary(c).level}_${day}${FILE_EXT}`;
}
